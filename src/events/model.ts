/**
 * Events, their plans (tasks, reminders, attendance, lessons) and templates,
 * and how each maps to and from RDF.
 *
 * Pure functions only, no I/O: `store.ts` reads and writes.
 *
 * Three kinds of document, all under `<pod>/events/` (docs/data-model.md):
 *
 * - `events/<id>.ttl`, subject `#event`: the public event, in the shape agreed
 *   with the federated calendar. Only `*.ttl` directly in `events/` are events.
 * - `events/<id>/tasks.ttl`: the private working side of that event. Each task,
 *   reminder and lesson is a Thing of its own, so the Matrix bot and this app
 *   can each change one without rewriting the others (store.ts saves one Thing
 *   at a time, and solid-client sends only the changed triples).
 * - `events/templates/<id>.ttl`, subject `#template`.
 *
 * Saving an event replaces only the predicates in `EVENT_OWNED`: anything
 * another app wrote on `#event` (a UiTdatabank id, the bot's notes) survives.
 */
import {
  addBoolean,
  addDatetime,
  addInteger,
  addLiteral,
  addStringNoLocale,
  addUrl,
  createThing,
  getBoolean,
  getInteger,
  getLiteral,
  getStringNoLocale,
  getThing,
  getThingAll,
  getUrl,
  getUrlAll,
  removeAll,
  type SolidDataset,
  type Thing,
} from "@inrupt/solid-client";
import { readLiteral } from "../lib/literal";
import { DCT, EV, MOM, MOM_OLD, RDF_TYPE, SCHEMA, XSD } from "./vocab";

// ── Dates ──────────────────────────────────────────────────

const pad = (n: number) => String(Math.abs(Math.trunc(n))).padStart(2, "0");

/**
 * `2026-12-12T14:00:00+01:00`: the local wall-clock time with its offset, as
 * agreed with the calendar app. solid-client's `addDatetime` writes UTC only
 * (`…T13:00:00Z`), which loses the time the space actually typed and reads
 * as "13:00" to anyone who doesn't convert.
 */
export function toOffsetIso(d: Date): string {
  const off = -d.getTimezoneOffset();
  const sign = off >= 0 ? "+" : "-";
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}${sign}${pad(off / 60)}:${pad(off % 60)}`;
}

/**
 * Reads an xsd:dateTime ourselves rather than with `getDatetime`: in
 * solid-client 3.0 `getDatetime` applies an offset the wrong way round
 * (`14:00:00+01:00` came back as 15:00 UTC instead of 13:00 UTC), which put
 * every event written by another app two hours off in winter. `Date.parse`
 * reads offsets correctly. A value with no offset is read as local time.
 */
export function readDateTime(t: Thing, p: string): Date | undefined {
  const lit = getLiteral(t, p);
  if (!lit) return undefined;
  const d = new Date(lit.value);
  return Number.isNaN(d.getTime()) ? undefined : d;
}

function addDateTime(t: Thing, p: string, d: Date): Thing {
  return addLiteral(t, p, {
    termType: "Literal",
    value: toOffsetIso(d),
    language: "",
    datatype: { termType: "NamedNode", value: XSD("dateTime") },
  } as Parameters<typeof addLiteral>[2]);
}

/** The local date (`2026-12-12`) and time (`14:00`) of a Date, for form inputs. */
export function dateInput(d: Date | undefined): string {
  return d ? `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}` : "";
}
export function timeInput(d: Date | undefined): string {
  return d ? `${pad(d.getHours())}:${pad(d.getMinutes())}` : "";
}
/** A local date and time from form inputs; undefined when either is missing. */
export function fromInputs(date: string, time: string): Date | undefined {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !/^\d{2}:\d{2}$/.test(time)) return undefined;
  const [y, m, d] = date.split("-").map(Number);
  const [h, min] = time.split(":").map(Number);
  return new Date(y, m - 1, d, h, min);
}

export function addDays(d: Date, days: number): Date {
  const out = new Date(d);
  out.setDate(out.getDate() + days);
  return out;
}

// ── Shared helpers ─────────────────────────────────────────

/**
 * Text written by another app may carry a language tag; `getStringNoLocale`
 * alone would show it as blank (see src/lib/literal.ts).
 */
const text = (t: Thing, p: string) => readLiteral(t, p, ["en", "nl", "fr"]) ?? "";

/** Only http(s) links are written as IRIs; anything else typed in a link field is dropped. */
export function cleanUrl(value: string): string {
  const v = value.trim();
  if (!v) return "";
  const withScheme = /^[a-z][a-z0-9+.-]*:/i.test(v) ? v : `https://${v}`;
  try {
    const u = new URL(withScheme);
    return u.protocol === "http:" || u.protocol === "https:" ? u.href : "";
  } catch {
    return "";
  }
}

export function docOf(id: string): string {
  return id.replace(/#.*$/, "");
}

/** `Repair café, 12 Dec!` → `repair-cafe-12-dec`. */
export function slugify(s: string): string {
  return s
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 48) || "event";
}

export function newId(): string {
  const alphabet = "abcdefghijkmnpqrstuvwxyz23456789";
  const bytes = crypto.getRandomValues(new Uint8Array(8));
  return [...bytes].map((b) => alphabet[b % alphabet.length]).join("");
}

// ── Event ──────────────────────────────────────────────────

export type EventStatus = "scheduled" | "cancelled" | "postponed" | "rescheduled" | "movedOnline";
export type Publication = "draft" | "published" | "closed";

const STATUS_IRI: Record<EventStatus, string> = {
  scheduled: SCHEMA("EventScheduled"),
  cancelled: SCHEMA("EventCancelled"),
  postponed: SCHEMA("EventPostponed"),
  rescheduled: SCHEMA("EventRescheduled"),
  movedOnline: SCHEMA("EventMovedOnline"),
};

export const STATUS_LABEL: Record<EventStatus, string> = {
  scheduled: "Scheduled",
  cancelled: "Cancelled",
  postponed: "Postponed",
  rescheduled: "Moved to a new date",
  movedOnline: "Moved online",
};

export interface EventRec {
  /** The subject IRI, `…/events/<id>.ttl#event`. Empty on an event not yet saved. */
  id: string;
  title: string;
  description: string;
  start?: Date;
  end?: Date;
  status: EventStatus;
  publication: Publication;
  placeName: string;
  placeAddress: string;
  /** The space's IRI on the Maps of Making map, when known. */
  space: string;
  /** Where people sign up: this app, pretix, UiTinVlaanderen. */
  registrationUrl: string;
  /** `10-14`, `12+`, as typed. */
  ageRange: string;
  /** null: not said. */
  free: boolean | null;
  price: string;
  /** Activities as words ("repair", "3D printing"); filters read them. */
  keywords: string[];
  /** Machines and tools used, as IRIs (Inventory items) or links. */
  machines: string[];
  image: string;
  /** The template it was made from. */
  template: string;
  organizer?: string;
  created?: Date;
  modified?: Date;
}

export function emptyEvent(): EventRec {
  return {
    id: "", title: "", description: "", status: "scheduled", publication: "draft", placeName: "", placeAddress: "", space: "",
    registrationUrl: "", ageRange: "", free: null, price: "", keywords: [], machines: [], image: "", template: "",
  };
}

/** The predicates this app writes on `#event`. Saving replaces these and leaves everything else alone. */
export const EVENT_OWNED = [
  SCHEMA("name"), SCHEMA("description"), SCHEMA("startDate"), SCHEMA("endDate"), SCHEMA("eventStatus"), MOM("publicationStatus"),
  SCHEMA("location"), MOM("space"), SCHEMA("url"), SCHEMA("typicalAgeRange"), SCHEMA("isAccessibleForFree"), SCHEMA("offers"),
  SCHEMA("keywords"), MOM("machine"), SCHEMA("image"), EV("template"), SCHEMA("dateModified"), DCT("modified"),
  // Cleared with the rest, so a saved event never says two things.
  MOM_OLD("publicationStatus"), MOM_OLD("space"), MOM_OLD("machine"),
];

export function eventSubject(docUrl: string): string {
  return `${docUrl}#event`;
}

export function thingToEvent(t: Thing, ds: SolidDataset): EventRec {
  const statusIri = getUrl(t, SCHEMA("eventStatus")) ?? "";
  const status = (Object.keys(STATUS_IRI) as EventStatus[]).find((k) => STATUS_IRI[k] === statusIri) ?? "scheduled";
  // Without the old address, a published event saved before the change would read as a draft.
  const pub = getStringNoLocale(t, MOM("publicationStatus")) ?? getStringNoLocale(t, MOM_OLD("publicationStatus"));
  const machines = getUrlAll(t, MOM("machine"));
  const placeIri = getUrl(t, SCHEMA("location"));
  const place = placeIri ? getThing(ds, placeIri) : null;
  const offerIri = getUrl(t, SCHEMA("offers"));
  const offer = offerIri ? getThing(ds, offerIri) : null;
  return {
    id: t.url,
    title: text(t, SCHEMA("name")),
    description: text(t, SCHEMA("description")),
    start: readDateTime(t, SCHEMA("startDate")),
    end: readDateTime(t, SCHEMA("endDate")),
    status,
    publication: pub === "published" || pub === "closed" ? pub : "draft",
    placeName: place ? text(place, SCHEMA("name")) : "",
    placeAddress: place ? text(place, SCHEMA("address")) : "",
    space: getUrl(t, MOM("space")) ?? getUrl(t, MOM_OLD("space")) ?? "",
    registrationUrl: getUrl(t, SCHEMA("url")) ?? "",
    ageRange: text(t, SCHEMA("typicalAgeRange")),
    free: getBoolean(t, SCHEMA("isAccessibleForFree")),
    price: offer ? text(offer, SCHEMA("price")) : "",
    keywords: (getStringNoLocale(t, SCHEMA("keywords")) ?? "").split(",").map((k) => k.trim()).filter(Boolean),
    machines: machines.length ? machines : getUrlAll(t, MOM_OLD("machine")),
    image: getUrl(t, SCHEMA("image")) ?? "",
    template: getUrl(t, EV("template")) ?? "",
    organizer: getUrl(t, SCHEMA("organizer")) ?? undefined,
    created: readDateTime(t, DCT("created")),
    modified: readDateTime(t, SCHEMA("dateModified")) ?? readDateTime(t, DCT("modified")),
  };
}

export function datasetToEvent(ds: SolidDataset, docUrl: string): EventRec | null {
  const t = getThing(ds, eventSubject(docUrl));
  return t ? thingToEvent(t, ds) : null;
}

/**
 * The event as Things to save: `#event`, plus `#place` and `#offer` when they
 * carry anything. Types another app added to `#event` are kept.
 */
export function applyEvent(existing: Thing | null, ev: EventRec, opts: { now: Date; organizer?: string }): Thing[] {
  let t = existing ?? createThing({ url: ev.id });
  for (const p of EVENT_OWNED) t = removeAll(t, p);
  if (!getUrlAll(t, RDF_TYPE).includes(SCHEMA("Event"))) t = addUrl(t, RDF_TYPE, SCHEMA("Event"));
  const doc = docOf(ev.id);
  const str = (th: Thing, p: string, v: string) => (v.trim() ? addStringNoLocale(th, p, v.trim()) : th);
  const out: Thing[] = [];

  t = str(t, SCHEMA("name"), ev.title);
  t = str(t, SCHEMA("description"), ev.description);
  if (ev.start) t = addDateTime(t, SCHEMA("startDate"), ev.start);
  if (ev.end) t = addDateTime(t, SCHEMA("endDate"), ev.end);
  t = addUrl(t, SCHEMA("eventStatus"), STATUS_IRI[ev.status]);
  t = addStringNoLocale(t, MOM("publicationStatus"), ev.publication);

  // The place always carries a name (agreed with the calendar), even when only the space is known.
  if (ev.placeName.trim() || ev.placeAddress.trim() || ev.space) {
    let place = createThing({ url: `${doc}#place` });
    place = addUrl(place, RDF_TYPE, SCHEMA("Place"));
    place = str(place, SCHEMA("name"), ev.placeName || ev.placeAddress || "The space");
    place = str(place, SCHEMA("address"), ev.placeAddress);
    out.push(place);
    t = addUrl(t, SCHEMA("location"), place.url);
  }
  const space = cleanUrl(ev.space);
  if (space) t = addUrl(t, MOM("space"), space);
  const reg = cleanUrl(ev.registrationUrl);
  if (reg) t = addUrl(t, SCHEMA("url"), reg);
  t = str(t, SCHEMA("typicalAgeRange"), ev.ageRange);
  if (ev.free !== null) t = addBoolean(t, SCHEMA("isAccessibleForFree"), ev.free);
  if (ev.price.trim() && ev.free !== true) {
    let offer = createThing({ url: `${doc}#offer` });
    offer = addUrl(offer, RDF_TYPE, SCHEMA("Offer"));
    offer = addStringNoLocale(offer, SCHEMA("price"), ev.price.trim().replace(",", "."));
    offer = addStringNoLocale(offer, SCHEMA("priceCurrency"), "EUR");
    out.push(offer);
    t = addUrl(t, SCHEMA("offers"), offer.url);
  }
  const kws = [...new Set(ev.keywords.map((k) => k.trim()).filter(Boolean))];
  if (kws.length) t = addStringNoLocale(t, SCHEMA("keywords"), kws.join(", "));
  for (const m of new Set(ev.machines)) {
    const u = cleanUrl(m);
    if (u) t = addUrl(t, MOM("machine"), u);
  }
  const img = cleanUrl(ev.image);
  if (img) t = addUrl(t, SCHEMA("image"), img);
  if (ev.template) t = addUrl(t, EV("template"), ev.template);

  // Organizer, created: written once (not in EVENT_OWNED).
  if (opts.organizer && !getUrl(t, SCHEMA("organizer"))) t = addUrl(t, SCHEMA("organizer"), opts.organizer);
  if (!getLiteral(t, DCT("created"))) t = addDateTime(t, DCT("created"), opts.now);
  // The calendar reads schema:dateModified for freshness; dct:modified is what the sibling apps read.
  t = addDateTime(t, SCHEMA("dateModified"), opts.now);
  t = addDatetime(t, DCT("modified"), opts.now);
  return [t, ...out];
}

/** "Needs a helper" is not stored: it is a published event with a task nobody holds. */
export type ListState = "draft" | "published" | "needsHelper" | "cancelled" | "closed" | "past";

export function listState(ev: EventRec, plan: Plan | null, now = new Date()): ListState {
  if (ev.publication === "closed") return "closed";
  if (ev.status === "cancelled") return "cancelled";
  if (ev.publication === "draft") return "draft";
  if ((ev.end ?? ev.start) && (ev.end ?? ev.start)! < now) return "past";
  if (plan && plan.tasks.some((t) => t.state === "open" || t.state === "needsHelp" || t.state === "handedOver")) return "needsHelper";
  return "published";
}

export const LIST_STATE_LABEL: Record<ListState, string> = {
  draft: "Draft",
  published: "Published",
  needsHelper: "Needs a helper",
  cancelled: "Cancelled",
  closed: "Closed",
  past: "To close",
};

// ── Tasks, reminders, lessons: the plan ────────────────────

export type TaskState = "open" | "taken" | "needsHelp" | "handedOver" | "done";

export const TASK_STATES: TaskState[] = ["open", "taken", "needsHelp", "handedOver", "done"];
export const TASK_STATE_LABEL: Record<TaskState, string> = {
  open: "Open",
  taken: "Taken",
  needsHelp: "Needs help",
  handedOver: "Handed over",
  done: "Done",
};
const TASK_STATE_IRI = (s: TaskState) => EV(s.charAt(0).toUpperCase() + s.slice(1));

export interface Task {
  /** The Thing's IRI. Empty on a new task. */
  id: string;
  name: string;
  /** The role, in a sentence: what this person is there to do. */
  role: string;
  /** One line per step. */
  checklist: string[];
  position: number;
  state: TaskState;
  /** Who holds it: a name or a Matrix id, as the bot or the fab manager wrote it. */
  holder: string;
  /** Their WebID, when known. */
  holderWebId: string;
}

export type Audience = "openTasks" | "taskHolders" | "crew" | "participants";
export const AUDIENCE_LABEL: Record<Audience, string> = {
  openTasks: "Open tasks to the community",
  taskHolders: "Each task holder, with their checklist",
  crew: "The whole crew",
  participants: "Participants",
};

export interface Reminder {
  id: string;
  /** Days relative to the start: -14 is two weeks before, 1 the day after. */
  offsetDays: number;
  audience: Audience;
  message: string;
  /** Set by whoever sends it (the Matrix bot). */
  sentAt?: Date;
}

export type LessonState = "proposed" | "applied" | "dismissed";

export interface Lesson {
  id: string;
  text: string;
  /** The task it is about, by name, when any. */
  task: string;
  by: string;
  state: LessonState;
  created?: Date;
}

export interface Attendance {
  interested: number;
  going: number;
  cancelled: number;
  attended: number;
  noShows: number;
}

export interface Plan {
  doc: string;
  event: string;
  tasks: Task[];
  reminders: Reminder[];
  lessons: Lesson[];
  attendance: Attendance;
  /** Notes carried from the template ("open sign-ups two weeks earlier"). */
  notes: string[];
}

export function emptyAttendance(): Attendance {
  return { interested: 0, going: 0, cancelled: 0, attended: 0, noShows: 0 };
}

/** `events/<id>.ttl#event` → `events/<id>/tasks.ttl`. */
export function planDocOf(eventId: string): string {
  return `${docOf(eventId).replace(/\.ttl$/, "")}/tasks.ttl`;
}

function isA(t: Thing, type: string): boolean {
  return getUrlAll(t, RDF_TYPE).includes(type);
}

const lines = (s: string) => s.split("\n").map((l) => l.trim()).filter(Boolean);

export function thingToTask(t: Thing): Task {
  const stateIri = getUrl(t, EV("taskState")) ?? "";
  return {
    id: t.url,
    name: text(t, SCHEMA("name")),
    role: text(t, SCHEMA("description")),
    checklist: lines(text(t, EV("checklist"))),
    position: getInteger(t, SCHEMA("position")) ?? 0,
    state: TASK_STATES.find((s) => TASK_STATE_IRI(s) === stateIri) ?? "open",
    holder: text(t, EV("holderName")),
    holderWebId: getUrl(t, SCHEMA("agent")) ?? "",
  };
}

/** A task as a Thing. `withState` is false in a template, where nobody holds anything yet. */
export function taskToThing(existing: Thing | null, task: Task, withState = true): Thing {
  let t = existing ?? createThing({ url: task.id });
  for (const p of [SCHEMA("name"), SCHEMA("description"), EV("checklist"), SCHEMA("position"), EV("taskState"), EV("holderName"), SCHEMA("agent")]) {
    t = removeAll(t, p);
  }
  if (!isA(t, EV("Task"))) t = addUrl(t, RDF_TYPE, EV("Task"));
  if (task.name.trim()) t = addStringNoLocale(t, SCHEMA("name"), task.name.trim());
  if (task.role.trim()) t = addStringNoLocale(t, SCHEMA("description"), task.role.trim());
  const cl = task.checklist.map((l) => l.trim()).filter(Boolean);
  if (cl.length) t = addStringNoLocale(t, EV("checklist"), cl.join("\n"));
  t = addInteger(t, SCHEMA("position"), task.position);
  if (withState) {
    t = addUrl(t, EV("taskState"), TASK_STATE_IRI(task.state));
    if (task.holder.trim()) t = addStringNoLocale(t, EV("holderName"), task.holder.trim());
    const w = cleanUrl(task.holderWebId);
    if (w) t = addUrl(t, SCHEMA("agent"), w);
  }
  return t;
}

const AUDIENCES = Object.keys(AUDIENCE_LABEL) as Audience[];

export function thingToReminder(t: Thing): Reminder {
  const aud = getUrl(t, EV("audience")) ?? "";
  return {
    id: t.url,
    offsetDays: getInteger(t, EV("offsetDays")) ?? 0,
    audience: AUDIENCES.find((a) => EV(a) === aud) ?? "crew",
    message: text(t, SCHEMA("text")),
    sentAt: readDateTime(t, EV("sentAt")),
  };
}

export function reminderToThing(existing: Thing | null, r: Reminder): Thing {
  let t = existing ?? createThing({ url: r.id });
  for (const p of [EV("offsetDays"), EV("audience"), SCHEMA("text")]) t = removeAll(t, p);
  if (!isA(t, EV("Reminder"))) t = addUrl(t, RDF_TYPE, EV("Reminder"));
  t = addInteger(t, EV("offsetDays"), Math.trunc(r.offsetDays));
  t = addUrl(t, EV("audience"), EV(r.audience));
  if (r.message.trim()) t = addStringNoLocale(t, SCHEMA("text"), r.message.trim());
  // ev:sentAt is the sender's to write; kept as found.
  return t;
}

const LESSON_STATES: LessonState[] = ["proposed", "applied", "dismissed"];

export function thingToLesson(t: Thing): Lesson {
  const s = getStringNoLocale(t, EV("lessonState")) as LessonState | null;
  return {
    id: t.url,
    text: text(t, SCHEMA("text")),
    task: text(t, EV("aboutTask")),
    by: text(t, EV("byName")),
    state: s && LESSON_STATES.includes(s) ? s : "proposed",
    created: readDateTime(t, DCT("created")),
  };
}

export function lessonToThing(existing: Thing | null, l: Lesson, now: Date): Thing {
  let t = existing ?? createThing({ url: l.id });
  for (const p of [SCHEMA("text"), EV("aboutTask"), EV("byName"), EV("lessonState")]) t = removeAll(t, p);
  if (!isA(t, EV("Lesson"))) t = addUrl(t, RDF_TYPE, EV("Lesson"));
  t = addStringNoLocale(t, SCHEMA("text"), l.text.trim());
  if (l.task.trim()) t = addStringNoLocale(t, EV("aboutTask"), l.task.trim());
  if (l.by.trim()) t = addStringNoLocale(t, EV("byName"), l.by.trim());
  t = addStringNoLocale(t, EV("lessonState"), l.state);
  if (!getLiteral(t, DCT("created"))) t = addDateTime(t, DCT("created"), now);
  return t;
}

const ATT_KEYS: (keyof Attendance)[] = ["interested", "going", "cancelled", "attended", "noShows"];

export function thingToAttendance(t: Thing | null): Attendance {
  const a = emptyAttendance();
  if (!t) return a;
  for (const k of ATT_KEYS) a[k] = Math.max(0, getInteger(t, EV(k)) ?? 0);
  return a;
}

/**
 * Counts, not people: who said "going" is personal data (GDPR, PRD risks), and
 * the report only needs the numbers. The bot may keep the individual RSVPs in
 * its own Things (schema:RsvpAction); the app reads only these counts.
 */
export function attendanceToThing(existing: Thing | null, url: string, a: Attendance): Thing {
  let t = existing ?? createThing({ url });
  for (const k of ATT_KEYS) t = removeAll(t, EV(k));
  if (!isA(t, EV("Attendance"))) t = addUrl(t, RDF_TYPE, EV("Attendance"));
  for (const k of ATT_KEYS) t = addInteger(t, EV(k), Math.max(0, Math.trunc(a[k] || 0)));
  return t;
}

export function datasetToPlan(ds: SolidDataset | null, doc: string, eventId: string): Plan {
  const plan: Plan = { doc, event: eventId, tasks: [], reminders: [], lessons: [], attendance: emptyAttendance(), notes: [] };
  if (!ds) return plan;
  for (const t of getThingAll(ds)) {
    if (isA(t, EV("Task"))) plan.tasks.push(thingToTask(t));
    else if (isA(t, EV("Reminder"))) plan.reminders.push(thingToReminder(t));
    else if (isA(t, EV("Lesson"))) plan.lessons.push(thingToLesson(t));
  }
  plan.attendance = thingToAttendance(getThing(ds, `${doc}#attendance`));
  const root = getThing(ds, `${doc}#plan`);
  if (root) plan.notes = lines(text(root, EV("notes")));
  plan.tasks.sort((a, b) => a.position - b.position || a.name.localeCompare(b.name));
  plan.reminders.sort((a, b) => a.offsetDays - b.offsetDays);
  plan.lessons.sort((a, b) => (a.created?.getTime() ?? 0) - (b.created?.getTime() ?? 0));
  return plan;
}

export function planRootThing(existing: Thing | null, doc: string, eventId: string, notes: string[], template: string): Thing {
  let t = existing ?? createThing({ url: `${doc}#plan` });
  for (const p of [EV("forEvent"), EV("notes"), EV("template")]) t = removeAll(t, p);
  if (!isA(t, EV("Plan"))) t = addUrl(t, RDF_TYPE, EV("Plan"));
  t = addUrl(t, EV("forEvent"), eventId);
  if (notes.length) t = addStringNoLocale(t, EV("notes"), notes.join("\n"));
  if (template) t = addUrl(t, EV("template"), template);
  return t;
}

// ── Templates ──────────────────────────────────────────────

export interface Template {
  /** `…/events/templates/<id>.ttl#template`. Empty on a new one. */
  id: string;
  name: string;
  /** The event's default title and description. */
  title: string;
  description: string;
  durationMinutes: number;
  keywords: string[];
  tasks: Task[];
  reminders: Reminder[];
  /** What was learned last time, shown on every new event from it. */
  notes: string[];
  modified?: Date;
}

export function emptyTemplate(): Template {
  return { id: "", name: "", title: "", description: "", durationMinutes: 120, keywords: [], tasks: [], reminders: [], notes: [] };
}

export function templateSubject(docUrl: string): string {
  return `${docUrl}#template`;
}

export function datasetToTemplate(ds: SolidDataset, docUrl: string): Template | null {
  const root = getThing(ds, templateSubject(docUrl));
  if (!root) return null;
  const tpl: Template = {
    id: root.url,
    name: text(root, SCHEMA("name")),
    title: text(root, EV("eventTitle")),
    description: text(root, SCHEMA("description")),
    durationMinutes: getInteger(root, EV("durationMinutes")) ?? 120,
    keywords: (getStringNoLocale(root, SCHEMA("keywords")) ?? "").split(",").map((k) => k.trim()).filter(Boolean),
    tasks: [],
    reminders: [],
    notes: lines(text(root, EV("notes"))),
    modified: readDateTime(root, DCT("modified")),
  };
  for (const t of getThingAll(ds)) {
    if (t.url === root.url) continue;
    if (isA(t, EV("Task"))) tpl.tasks.push(thingToTask(t));
    else if (isA(t, EV("Reminder"))) tpl.reminders.push(thingToReminder(t));
  }
  tpl.tasks.sort((a, b) => a.position - b.position);
  tpl.reminders.sort((a, b) => a.offsetDays - b.offsetDays);
  return tpl;
}

/** A template is written whole: only the space team edits it, and only from here or by approving a lesson. */
export function templateToThings(tpl: Template, now: Date): Thing[] {
  const doc = docOf(tpl.id);
  let root = createThing({ url: tpl.id });
  root = addUrl(root, RDF_TYPE, EV("EventTemplate"));
  root = addStringNoLocale(root, SCHEMA("name"), tpl.name.trim() || tpl.title.trim() || "Template");
  if (tpl.title.trim()) root = addStringNoLocale(root, EV("eventTitle"), tpl.title.trim());
  if (tpl.description.trim()) root = addStringNoLocale(root, SCHEMA("description"), tpl.description.trim());
  root = addInteger(root, EV("durationMinutes"), Math.max(0, Math.trunc(tpl.durationMinutes || 0)));
  const kws = [...new Set(tpl.keywords.map((k) => k.trim()).filter(Boolean))];
  if (kws.length) root = addStringNoLocale(root, SCHEMA("keywords"), kws.join(", "));
  const notes = tpl.notes.map((n) => n.trim()).filter(Boolean);
  if (notes.length) root = addStringNoLocale(root, EV("notes"), notes.join("\n"));
  root = addDatetime(root, DCT("modified"), now);
  const tasks = tpl.tasks.map((t, i) => taskToThing(null, { ...t, id: `${doc}#task-${i + 1}`, position: i + 1 }, false));
  const reminders = tpl.reminders.map((r, i) => reminderToThing(null, { ...r, id: `${doc}#reminder-${i + 1}` }));
  for (const t of [...tasks, ...reminders]) root = addUrl(root, EV("part"), t.url);
  return [root, ...tasks, ...reminders];
}

/** The plan a new event starts with: the template's tasks, reminders and notes, nobody holding anything. */
export function planFromTemplate(tpl: Template | null, planDoc: string, eventId: string): Plan {
  return {
    doc: planDoc,
    event: eventId,
    tasks: (tpl?.tasks ?? []).map((t, i) => ({ ...t, id: `${planDoc}#task-${newId()}`, position: i + 1, state: "open", holder: "", holderWebId: "" })),
    reminders: (tpl?.reminders ?? []).map((r) => ({ ...r, id: `${planDoc}#reminder-${newId()}`, sentAt: undefined })),
    lessons: [],
    attendance: emptyAttendance(),
    notes: [...(tpl?.notes ?? [])],
  };
}

/** A lesson about a task goes on that task's checklist; any other becomes a note on the template. */
export function applyLessonToTemplate(tpl: Template, lesson: Lesson): Template {
  const task = lesson.task ? tpl.tasks.find((t) => t.name.toLowerCase() === lesson.task.toLowerCase()) : undefined;
  if (task) {
    return { ...tpl, tasks: tpl.tasks.map((t) => (t === task ? { ...t, checklist: [...t.checklist, lesson.text.trim()] } : t)) };
  }
  return { ...tpl, notes: [...tpl.notes, lesson.text.trim()] };
}
