/**
 * Reading and writing events, plans and templates in the pod.
 *
 * Layout (docs/data-model.md), all in the signed-in account's pod (for a
 * space, the space's own account):
 *
 *   events/<yyyy-mm-dd>-<slug>.ttl     the public event, `#event`
 *   events/<yyyy-mm-dd>-<slug>/tasks.ttl  its tasks, reminders, attendance, lessons
 *   events/templates/<id>.ttl           a template, `#template`
 *   events/events.ics                   the published events, for subscriptions
 *
 * The id is fixed when the event is created and never renamed when its date
 * moves, so links to it (the calendar's, the bot's, a UiTdatabank sync) keep
 * working. Read the date from the triples, never from the file name.
 *
 * Nothing here sets access. Publishing an event marks it `published`; making
 * `events/` readable to the public while `events/*\/` and `events/templates/`
 * stay with the team is done once in Backoffice.
 *
 * The kit's two rules hold:
 * - Screens read through `readTurtle` (ETag revalidation, ADR 007).
 * - Writes never start from what a screen showed: each reads the document
 *   fresh and saves only the difference. The plan document is also written by
 *   the Matrix bot, so every change there is one Thing (a task, a reminder, a
 *   lesson, the counts), never the whole document.
 */
import {
  createSolidDataset,
  deleteFile,
  FetchError,
  getContainedResourceUrlAll,
  getSolidDataset,
  getThing,
  getThingAll,
  overwriteFile,
  removeThing,
  saveSolidDatasetAt,
  setThing,
  type SolidDataset,
  type Thing,
} from "@inrupt/solid-client";
import { authFetch } from "../lib/auth";
import { readTurtle } from "../lib/read";
import { APP_NAME } from "../config";
import { buildIcs } from "./ics";
import {
  applyEvent,
  attendanceToThing,
  datasetToEvent,
  datasetToPlan,
  datasetToTemplate,
  dateInput,
  docOf,
  eventSubject,
  lessonToThing,
  newId,
  planDocOf,
  planFromTemplate,
  planRootThing,
  reminderToThing,
  slugify,
  taskToThing,
  templateSubject,
  templateToThings,
  type Attendance,
  type EventRec,
  type Lesson,
  type Plan,
  type Reminder,
  type Task,
  type Template,
} from "./model";

const displayFetch: typeof fetch = async (input) => {
  const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
  const res = await readTurtle(url);
  // readTurtle hands back `new Response(body)`, whose `url` is "": solid-client
  // resolves IRIs against it and would throw "Invalid base URL".
  if (!res.url) Object.defineProperty(res, "url", { value: url });
  return res;
};

function isNotFound(err: unknown): boolean {
  return err instanceof FetchError && err.statusCode === 404;
}

/** How many documents are read at once. */
const PARALLEL_READS = 8;

async function inBatches<T, R>(xs: T[], f: (x: T) => Promise<R>): Promise<R[]> {
  const out: R[] = [];
  for (let i = 0; i < xs.length; i += PARALLEL_READS) out.push(...(await Promise.all(xs.slice(i, i + PARALLEL_READS).map(f))));
  return out;
}

export interface Loaded {
  events: EventRec[];
  /** By event id. Every event has one, empty when its plan document is missing. */
  plans: Map<string, Plan>;
  templates: Template[];
}

export class EventStore {
  /** `<pod>/events/`. */
  readonly root: string;
  readonly templatesRoot: string;
  readonly icsUrl: string;
  readonly webId: string;
  /** Called after an event is saved: `main.ts` adds them to the type index. */
  onSaved: () => void = () => undefined;

  constructor(podRoot: string, webId = "", folder = "events/") {
    this.root = new URL(folder, podRoot).href;
    this.templatesRoot = `${this.root}templates/`;
    this.icsUrl = `${this.root}events.ics`;
    this.webId = webId;
  }

  // ── I/O, overridden by the demo store ──

  protected async listDocs(container: string): Promise<string[]> {
    try {
      const ds = await getSolidDataset(container, { fetch: displayFetch });
      // Only documents directly inside: sub-containers (each event's folder, templates/) end in "/".
      return getContainedResourceUrlAll(ds).filter((u) => u.endsWith(".ttl"));
    } catch (err) {
      if (isNotFound(err)) return [];
      throw err;
    }
  }

  protected async read(doc: string): Promise<SolidDataset | null> {
    try {
      return await getSolidDataset(doc, { fetch: displayFetch });
    } catch (err) {
      if (isNotFound(err)) return null;
      throw err;
    }
  }

  protected async readFresh(doc: string): Promise<SolidDataset> {
    try {
      return await getSolidDataset(doc, { fetch: authFetch });
    } catch (err) {
      if (isNotFound(err)) return createSolidDataset();
      throw err;
    }
  }

  protected async write(doc: string, ds: SolidDataset): Promise<void> {
    await saveSolidDatasetAt(doc, ds, { fetch: authFetch });
  }

  protected async remove(url: string): Promise<void> {
    try {
      await deleteFile(url, { fetch: authFetch });
    } catch (err) {
      if (!isNotFound(err)) throw err;
    }
  }

  protected async writeText(url: string, body: string, contentType: string): Promise<void> {
    await overwriteFile(url, new Blob([body], { type: contentType }), { contentType, fetch: authFetch });
  }

  // ── Loading ──

  async load(): Promise<Loaded> {
    const [eventDocs, templateDocs] = await Promise.all([this.listDocs(this.root), this.listDocs(this.templatesRoot)]);
    const events = (await inBatches(eventDocs, async (doc) => {
      const ds = await this.read(doc);
      return ds ? datasetToEvent(ds, doc) : null;
    })).filter((e): e is EventRec => !!e);
    const plans = new Map<string, Plan>();
    await inBatches(events, async (ev) => {
      const doc = planDocOf(ev.id);
      plans.set(ev.id, datasetToPlan(await this.read(doc), doc, ev.id));
    });
    const templates = (await inBatches(templateDocs, async (doc) => {
      const ds = await this.read(doc);
      return ds ? datasetToTemplate(ds, doc) : null;
    })).filter((t): t is Template => !!t);
    events.sort((a, b) => (a.start?.getTime() ?? Infinity) - (b.start?.getTime() ?? Infinity));
    templates.sort((a, b) => a.name.localeCompare(b.name));
    return { events, plans, templates };
  }

  // ── Events ──

  /** A new event's subject: `events/2026-12-12-repair-cafe.ttl#event`, made unique against what exists. */
  async newEventId(ev: EventRec): Promise<string> {
    const base = `${ev.start ? dateInput(ev.start) : "undated"}-${slugify(ev.title)}`;
    const taken = new Set(await this.listDocs(this.root));
    let name = base;
    for (let n = 2; taken.has(`${this.root}${name}.ttl`); n++) name = `${base}-${n}`;
    return eventSubject(`${this.root}${name}.ttl`);
  }

  /** Writes `#event` (and `#place`, `#offer`), keeping what other apps wrote, then refreshes the feed. */
  async saveEvent(ev: EventRec, now = new Date()): Promise<EventRec> {
    const saved = { ...ev, id: ev.id || (await this.newEventId(ev)) };
    const doc = docOf(saved.id);
    let ds = await this.readFresh(doc);
    // #place and #offer are this app's: dropped and rewritten, so a cleared price leaves no offer behind.
    for (const frag of ["#place", "#offer"]) {
      const t = getThing(ds, `${doc}${frag}`);
      if (t) ds = removeThing(ds, t);
    }
    for (const t of applyEvent(getThing(ds, saved.id), saved, { now, organizer: this.webId || undefined })) ds = setThing(ds, t);
    await this.write(doc, ds);
    this.onSaved();
    await this.refreshFeed(now);
    return datasetToEvent(ds, doc) ?? saved;
  }

  /** A new event and its plan, from a template (or none). */
  async createEvent(ev: EventRec, template: Template | null, now = new Date()): Promise<EventRec> {
    const saved = await this.saveEvent({ ...ev, template: template?.id ?? "" }, now);
    const planDoc = planDocOf(saved.id);
    const plan = planFromTemplate(template, planDoc, saved.id);
    let ds = await this.readFresh(planDoc);
    ds = setThing(ds, planRootThing(getThing(ds, `${planDoc}#plan`), planDoc, saved.id, plan.notes, template?.id ?? ""));
    for (const t of plan.tasks) ds = setThing(ds, taskToThing(null, t));
    for (const r of plan.reminders) ds = setThing(ds, reminderToThing(null, r));
    ds = setThing(ds, attendanceToThing(null, `${planDoc}#attendance`, plan.attendance));
    await this.write(planDoc, ds);
    return saved;
  }

  /** Deletes the event, its plan and its folder, whatever other apps wrote there. */
  async deleteEvent(ev: EventRec, now = new Date()): Promise<void> {
    const planDoc = planDocOf(ev.id);
    await this.remove(planDoc);
    await this.remove(planDoc.replace(/tasks\.ttl$/, ""));
    await this.remove(docOf(ev.id));
    await this.refreshFeed(now);
  }

  /** Rewrites `events/events.ics` from what is in the pod now. */
  async refreshFeed(now = new Date()): Promise<void> {
    const docs = await this.listDocs(this.root);
    const events = (await inBatches(docs, async (doc) => {
      const ds = await this.readFresh(doc);
      return getThingAll(ds).length ? datasetToEvent(ds, doc) : null;
    })).filter((e): e is EventRec => !!e);
    await this.writeText(this.icsUrl, buildIcs(events, { name: APP_NAME, now }), "text/calendar");
  }

  // ── The plan: one Thing per write ──

  private async saveThing(doc: string, build: (existing: Thing | null, ds: SolidDataset) => Thing): Promise<void> {
    let ds = await this.readFresh(doc);
    const t = build(null, ds);
    ds = setThing(ds, build(getThing(ds, t.url), ds));
    await this.write(doc, ds);
  }

  private async removeThingAt(doc: string, url: string): Promise<void> {
    let ds = await this.readFresh(doc);
    const t = getThing(ds, url);
    if (!t) return;
    ds = removeThing(ds, t);
    await this.write(doc, ds);
  }

  newTaskId(plan: Plan): string {
    return `${plan.doc}#task-${newId()}`;
  }

  async saveTask(plan: Plan, task: Task): Promise<void> {
    const t = { ...task, id: task.id || this.newTaskId(plan) };
    await this.saveThing(plan.doc, (existing) => taskToThing(existing, t));
  }

  async removeTask(plan: Plan, task: Task): Promise<void> {
    await this.removeThingAt(plan.doc, task.id);
  }

  async saveReminder(plan: Plan, r: Reminder): Promise<void> {
    const rem = { ...r, id: r.id || `${plan.doc}#reminder-${newId()}` };
    await this.saveThing(plan.doc, (existing) => reminderToThing(existing, rem));
  }

  async removeReminder(plan: Plan, r: Reminder): Promise<void> {
    await this.removeThingAt(plan.doc, r.id);
  }

  async saveLesson(plan: Plan, l: Lesson, now = new Date()): Promise<void> {
    const lesson = { ...l, id: l.id || `${plan.doc}#lesson-${newId()}` };
    await this.saveThing(plan.doc, (existing) => lessonToThing(existing, lesson, now));
  }

  async saveAttendance(plan: Plan, a: Attendance): Promise<void> {
    await this.saveThing(plan.doc, (existing) => attendanceToThing(existing, `${plan.doc}#attendance`, a));
  }

  // ── Templates ──

  newTemplateId(name: string): string {
    return templateSubject(`${this.templatesRoot}${slugify(name)}-${newId().slice(0, 4)}.ttl`);
  }

  /** Writes the whole template: its tasks and reminders are replaced by the ones given. */
  async saveTemplate(tpl: Template, now = new Date()): Promise<Template> {
    const saved = { ...tpl, id: tpl.id || this.newTemplateId(tpl.name || tpl.title) };
    const doc = docOf(saved.id);
    let ds = await this.readFresh(doc);
    for (const t of getThingAll(ds)) ds = removeThing(ds, t);
    for (const t of templateToThings(saved, now)) ds = setThing(ds, t);
    await this.write(doc, ds);
    return datasetToTemplate(ds, doc) ?? saved;
  }

  async deleteTemplate(tpl: Template): Promise<void> {
    await this.remove(docOf(tpl.id));
  }
}

/** The same app with nothing leaving the tab: `?demo`. Gone on reload. */
export class DemoStore extends EventStore {
  readonly docs = new Map<string, SolidDataset>();
  readonly files = new Map<string, string>();

  constructor() {
    super("https://demo.invalid/", "https://demo.invalid/profile/card#me");
  }

  protected async listDocs(container: string): Promise<string[]> {
    return [...this.docs.keys()].filter((d) => d.startsWith(container) && !d.slice(container.length).includes("/"));
  }

  protected async read(doc: string): Promise<SolidDataset | null> {
    return this.docs.get(doc) ?? null;
  }

  protected async readFresh(doc: string): Promise<SolidDataset> {
    return this.docs.get(doc) ?? createSolidDataset();
  }

  protected async write(doc: string, ds: SolidDataset): Promise<void> {
    this.docs.set(doc, ds);
  }

  protected async remove(url: string): Promise<void> {
    this.docs.delete(url);
    this.files.delete(url);
  }

  protected async writeText(url: string, body: string): Promise<void> {
    this.files.set(url, body);
  }
}
