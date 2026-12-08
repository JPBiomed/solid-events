/**
 * One event: what it is, who does what, when the reminders go, who came, and
 * what was learned. The fab manager's view of the PRD's "task board", "event
 * summary" and "post-event questions"; the Matrix bot reads and writes the
 * same Things in `events/<id>/tasks.ttl`.
 *
 * Task state and holder, and the head counts, save as soon as they change
 * and do not re-render the screen: a re-render here would drop whatever the
 * person was typing in the next row (CLAUDE.md, "a re-render destroys…").
 * Adding or removing something re-renders, because the list itself changes.
 */
import {
  addDays,
  applyLessonToTemplate,
  AUDIENCE_LABEL,
  STATUS_LABEL,
  TASK_STATE_LABEL,
  TASK_STATES,
  type Attendance,
  type Audience,
  type EventRec,
  type Lesson,
  type Plan,
  type Task,
  type TaskState,
} from "../model";
import { registerRoute, type Ctx } from "../routes";
import { ICON } from "../icons";
import { $, busy, esc, eventByShortId, eventHref, fullDate, renderFrame, stateBadge, stateOf, templateHref, toast, when } from "../ui";

function notFound(ctx: Ctx): void {
  renderFrame(ctx, { title: "Not found", body: `<p class="lead">This event may have been deleted.</p><p><a href="#/">Back to the events</a></p>` });
}

function detail(icon: string, label: string, value: string): string {
  return value ? `<li class="detail">${icon}<div><div class="detail-label">${esc(label)}</div><div>${value}</div></div></li>` : "";
}

const link = (url: string, text: string) => `<a href="${esc(url)}" target="_blank" rel="noopener">${esc(text)}</a>`;

function hostOf(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return url;
  }
}

function aboutSection(ev: EventRec): string {
  const price = ev.free === true ? "Free" : ev.price ? `€${ev.price}` : ev.free === false ? "Paid" : "";
  return `
    <section class="card-section stack">
      <ul class="details">
        ${detail(ICON.calendar, "When", esc(when(ev)))}
        ${detail(ICON.place, "Where", esc([ev.placeName, ev.placeAddress].filter(Boolean).join(", ")))}
        ${detail(ICON.note, "Description", `<span class="pre">${esc(ev.description)}</span>`.replace(/<span class="pre"><\/span>/, ""))}
        ${detail(ICON.tag, "Price and ages", esc([price, ev.ageRange && `Ages ${ev.ageRange}`].filter(Boolean).join(" · ")))}
        ${detail(ICON.tag, "Activities", esc(ev.keywords.join(", ")))}
        ${detail(ICON.wrench, "Machines and tools", ev.machines.map((m) => link(m, hostOf(m))).join("<br />"))}
        ${detail(ICON.link, "Sign-up", ev.registrationUrl ? link(ev.registrationUrl, hostOf(ev.registrationUrl)) : "")}
        ${ev.status !== "scheduled" ? detail(ICON.bell, "Status", esc(STATUS_LABEL[ev.status])) : ""}
      </ul>
    </section>`;
}

// ── Tasks ──

function taskRow(task: Task): string {
  const id = esc(task.id);
  return `
    <li class="ev-task ev-task-${task.state}" data-task="${id}">
      <div class="ev-task-head">
        <div class="item-text">
          <span class="item-name">${esc(task.name || "Task")}</span>
          ${task.role ? `<span class="item-sub ev-wrap">${esc(task.role)}</span>` : ""}
        </div>
        <button type="button" class="ghost icon-button small" data-remove-task aria-label="Remove ${esc(task.name)}">${ICON.trash}</button>
      </div>
      <div class="ev-task-fields">
        <div class="field"><label>State
          <select data-task-state>${TASK_STATES.map((s) => `<option value="${s}"${s === task.state ? " selected" : ""}>${TASK_STATE_LABEL[s]}</option>`).join("")}</select></label></div>
        <div class="field"><label>Who
          <input data-task-holder value="${esc(task.holder)}" placeholder="Name or @matrix:id" /></label></div>
      </div>
      ${task.checklist.length ? `<details class="more-details"><summary>Checklist (${task.checklist.length})</summary><ul class="ev-checklist">${task.checklist.map((c) => `<li>${esc(c)}</li>`).join("")}</ul></details>` : ""}
    </li>`;
}

function tasksSection(plan: Plan): string {
  const covered = plan.tasks.filter((t) => t.state === "taken" || t.state === "done").length;
  return `
    <section class="stack" aria-labelledby="h-tasks">
      <h2 id="h-tasks" class="list-heading">${ICON.people} Tasks${plan.tasks.length ? ` · ${covered} of ${plan.tasks.length} covered` : ""}</h2>
      ${plan.tasks.length ? `<ul class="ev-tasks">${plan.tasks.map(taskRow).join("")}</ul>` : `<p class="hint">No tasks yet.</p>`}
      <details class="more-details">
        <summary>Add a task</summary>
        <form id="add-task" class="stack">
          <div class="field"><label for="t-name">Task</label><input id="t-name" name="name" required placeholder="Logistics" /></div>
          <div class="field"><label for="t-role">What this person does</label><input id="t-role" name="role" placeholder="Sets up and clears the room" /></div>
          <div class="field"><label for="t-check">Checklist, one step per line</label><textarea id="t-check" name="checklist" rows="3"></textarea></div>
          <div><button type="submit">Add task</button></div>
        </form>
      </details>
    </section>`;
}

// ── Reminders ──

function remindersSection(ev: EventRec, plan: Plan): string {
  const label = (d: number) => (d === 0 ? "On the day" : d < 0 ? `${-d} day${d === -1 ? "" : "s"} before` : `${d} day${d === 1 ? "" : "s"} after`);
  const rows = plan.reminders.map((r) => `
      <li class="ev-reminder" data-reminder="${esc(r.id)}">
        <span class="ev-date">${esc(label(r.offsetDays))}</span>
        <span class="item-text">
          <span>${esc(AUDIENCE_LABEL[r.audience])}</span>
          <span class="item-sub ev-wrap">${esc(r.message)}${ev.start ? ` · ${esc(fullDate(addDays(ev.start, r.offsetDays)))}` : ""}</span>
        </span>
        <span class="ev-reminder-end"><span class="item-sub">${r.sentAt ? `${ICON.check} Sent` : ""}</span>
        <button type="button" class="ghost icon-button small" data-remove-reminder aria-label="Remove reminder">${ICON.trash}</button></span>
      </li>`).join("");
  return `
    <section class="stack" aria-labelledby="h-rem">
      <h2 id="h-rem" class="list-heading">${ICON.bell} Reminders</h2>
      <p class="hint">Sent in Matrix by the map bot on these days. This app keeps the schedule; it sends nothing itself.</p>
      ${plan.reminders.length ? `<ul class="ev-reminders">${rows}</ul>` : `<p class="hint">No reminders.</p>`}
      <details class="more-details">
        <summary>Add a reminder</summary>
        <form id="add-reminder" class="stack">
          <div class="field-pair">
            <div class="field"><label for="r-days">Days from the event (−7 is a week before)</label><input id="r-days" name="days" type="number" value="-2" /></div>
            <div class="field"><label for="r-aud">To</label><select id="r-aud" name="audience">${(Object.keys(AUDIENCE_LABEL) as Audience[]).map((a) => `<option value="${a}">${esc(AUDIENCE_LABEL[a])}</option>`).join("")}</select></div>
          </div>
          <div class="field"><label for="r-msg">Message</label><input id="r-msg" name="message" placeholder="Your checklist for Saturday" /></div>
          <div><button type="submit">Add reminder</button></div>
        </form>
      </details>
    </section>`;
}

// ── Attendance and summary ──

const ATT: [keyof Attendance, string][] = [
  ["interested", "Interested"],
  ["going", "Going"],
  ["cancelled", "Cancelled"],
  ["attended", "Came"],
  ["noShows", "No-shows"],
];

function attendanceSection(plan: Plan): string {
  return `
    <section class="stack" aria-labelledby="h-att">
      <h2 id="h-att" class="list-heading">${ICON.people} Participants</h2>
      <p class="hint">Counts only, no names. The bot updates them from the chat; correct them here after the day.</p>
      <form id="attendance" class="ev-counts">
        ${ATT.map(([k, label]) => `<div class="field"><label for="a-${k}">${label}</label><input id="a-${k}" name="${k}" type="number" min="0" inputmode="numeric" value="${plan.attendance[k]}" /></div>`).join("")}
      </form>
    </section>`;
}

// ── Lessons ──

function lessonsSection(ev: EventRec, plan: Plan, hasTemplate: boolean): string {
  const row = (l: Lesson) => `
      <li class="ev-lesson" data-lesson="${esc(l.id)}">
        <p class="ev-wrap">${esc(l.text)}</p>
        <p class="item-sub">${esc([l.task && `About ${l.task}`, l.by && `from ${l.by}`].filter(Boolean).join(", "))}
          ${l.state === "applied" ? " · Added to the template" : l.state === "dismissed" ? " · Set aside" : ""}</p>
        ${l.state === "proposed" ? `<div class="ask-actions">
          ${hasTemplate ? `<button type="button" class="small" data-apply-lesson>${ICON.check}<span>Add to the template</span></button>` : ""}
          <button type="button" class="ghost small" data-dismiss-lesson>Set aside</button></div>` : ""}
      </li>`;
  return `
    <section class="stack" aria-labelledby="h-les">
      <h2 id="h-les" class="list-heading">${ICON.book} Lessons</h2>
      <p class="hint">The day after, the bot asks each task holder what to change. Approved lessons go into the template${hasTemplate ? "" : " (this event has none)"}, so the next ${esc(ev.title || "event")} starts with them.</p>
      ${plan.lessons.length ? `<ul class="ev-lessons">${plan.lessons.map(row).join("")}</ul>` : ""}
      <details class="more-details">
        <summary>Add a lesson</summary>
        <form id="add-lesson" class="stack">
          <div class="field"><label for="l-text">What to do differently</label><textarea id="l-text" name="text" rows="2" required placeholder="Bring at least four extension cords."></textarea></div>
          <div class="field-pair">
            <div class="field"><label for="l-task">About</label><select id="l-task" name="task"><option value="">The whole event</option>${plan.tasks.map((t) => `<option>${esc(t.name)}</option>`).join("")}</select></div>
            <div class="field"><label for="l-by">From</label><input id="l-by" name="by" placeholder="Who said it" /></div>
          </div>
          <div><button type="submit">Add lesson</button></div>
        </form>
      </details>
    </section>`;
}

function summarySection(ev: EventRec, plan: Plan): string {
  const holders = new Set(plan.tasks.map((t) => (t.holderWebId || t.holder).trim().toLowerCase()).filter(Boolean));
  const applied = plan.lessons.filter((l) => l.state === "applied").length;
  return `
    <section class="card-section stack ev-summary" aria-labelledby="h-sum">
      <h2 id="h-sum">Summary</h2>
      <p class="lead">${esc(ev.title)}: ${plan.attendance.attended} came${plan.attendance.noShows ? `, ${plan.attendance.noShows} no-show${plan.attendance.noShows === 1 ? "" : "s"}` : ""}, ${holders.size} volunteer${holders.size === 1 ? "" : "s"}, ${plan.lessons.length} lesson${plan.lessons.length === 1 ? "" : "s"}${applied ? ` (${applied} added to the template)` : ""}.</p>
      ${ev.publication === "closed" ? `<p class="hint">${ICON.check} Closed. It counts in the <a href="#/report">report</a>.</p>` : `<p class="hint">Check the counts below, then close the event: it goes into the report.</p>`}
    </section>`;
}

// ── The screen ──

function actions(ev: EventRec): string {
  const btn = (id: string, label: string, icon = "", ghost = true) => `<button type="button" class="${ghost ? "ghost " : ""}small" id="${id}">${icon}<span>${esc(label)}</span></button>`;
  const past = !!ev.start && (ev.end ?? ev.start) < new Date();
  return [
    `<a class="button-link ghost small" href="${esc(eventHref(ev))}/edit">${ICON.edit}<span>Edit</span></a>`,
    ev.publication === "draft" ? btn("publish", "Publish", ICON.check, false) : "",
    ev.publication === "published" && past ? btn("close", "Close event", ICON.check, false) : "",
    ev.publication === "published" && !past ? btn("unpublish", "Back to draft") : "",
    ev.publication === "closed" ? btn("reopen", "Reopen") : "",
    ev.publication !== "closed" ? (ev.status === "cancelled" ? btn("reinstate", "Reinstate") : btn("cancel", "Cancel event")) : "",
    btn("delete", "Delete", ICON.trash),
  ].filter(Boolean).join("");
}

function renderEvent(ctx: Ctx): void {
  const ev = eventByShortId(ctx, ctx.params.id);
  if (!ev) return notFound(ctx);
  const plan = ctx.data.plans.get(ev.id)!;
  const tpl = ctx.data.templates.find((t) => t.id === ev.template);
  const past = !!ev.start && (ev.end ?? ev.start) < new Date();
  renderFrame(ctx, {
    title: ev.title || "Untitled event",
    back: "#/",
    actions: actions(ev),
    body: `
      <p class="item-kind">${stateBadge(stateOf(ctx, ev))} ${tpl ? `From the <a href="${esc(templateHref(tpl))}">${esc(tpl.name)}</a> template` : ""}</p>
      ${plan.notes.length ? `<div class="notice ev-notes stack"><strong>Note from last time</strong>${plan.notes.map((n) => `<p class="ev-wrap">${esc(n)}</p>`).join("")}</div>` : ""}
      ${aboutSection(ev)}
      ${past || ev.publication === "closed" ? summarySection(ev, plan) : ""}
      ${tasksSection(plan)}
      ${attendanceSection(plan)}
      ${remindersSection(ev, plan)}
      ${lessonsSection(ev, plan, !!tpl)}
      <p class="hint">${ICON.lock} ${ev.publication === "draft" ? "A draft: only you see it." : "Published: calendars, the map and the feed show it once its file is public (set in Backoffice)."} Tasks, counts and lessons stay with your team.</p>
      <p class="meta">Subscribe link for calendar apps: <code>${esc(ctx.store.icsUrl)}</code></p>
      <dialog class="sheet" id="confirm-delete">
        <form method="dialog" class="stack">
          <h2>Delete ${esc(ev.title)}?</h2>
          <p class="hint">This removes the event, its tasks, counts and lessons from your pod. To keep it in the report, close it instead.</p>
          <div class="sheet-actions"><button type="button" class="ghost" data-close>Keep it</button><button type="submit" id="confirm">Delete</button></div>
        </form>
      </dialog>`,
  });
  wire(ctx, ev, plan);
}

function wire(ctx: Ctx, ev: EventRec, plan: Plan): void {
  const app = ctx.app;
  const setEvent = (patch: Partial<EventRec>, message: string) => (e: Event) =>
    void busy(e.currentTarget as HTMLButtonElement, async () => {
      await ctx.store.saveEvent({ ...ev, ...patch });
      toast(message);
      await ctx.refresh();
    });
  app.querySelector("#publish")?.addEventListener("click", setEvent({ publication: "published" }, "Published. It is in the feed, and calendars read it once its file is public."));
  app.querySelector("#unpublish")?.addEventListener("click", setEvent({ publication: "draft" }, "Back to draft."));
  app.querySelector("#close")?.addEventListener("click", setEvent({ publication: "closed" }, "Closed. It counts in the report."));
  app.querySelector("#reopen")?.addEventListener("click", setEvent({ publication: "published" }, "Reopened."));
  app.querySelector("#cancel")?.addEventListener("click", setEvent({ status: "cancelled" }, "Cancelled. Calendars show it struck through."));
  app.querySelector("#reinstate")?.addEventListener("click", setEvent({ status: "scheduled" }, "Back on."));

  const dialog = $(app, "#confirm-delete") as HTMLDialogElement;
  $(app, "#delete").addEventListener("click", () => dialog.showModal());
  dialog.querySelector("[data-close]")!.addEventListener("click", () => dialog.close());
  dialog.querySelector("form")!.addEventListener("submit", (e) => {
    e.preventDefault();
    void busy($(app, "#confirm") as HTMLButtonElement, async () => {
      await ctx.store.deleteEvent(ev);
      dialog.close();
      toast("Deleted.");
      ctx.go("/");
    });
  });

  // Tasks: state and holder save in place.
  app.querySelectorAll<HTMLElement>("[data-task]").forEach((li) => {
    const task = plan.tasks.find((t) => t.id === li.dataset.task)!;
    const state = li.querySelector<HTMLSelectElement>("[data-task-state]")!;
    const holder = li.querySelector<HTMLInputElement>("[data-task-holder]")!;
    const save = async () => {
      try {
        await ctx.store.saveTask(plan, task);
        li.className = `ev-task ev-task-${task.state}`;
        toast(`${task.name}: ${TASK_STATE_LABEL[task.state].toLowerCase()}${task.holder ? `, ${task.holder}` : ""}.`);
      } catch (err) {
        toast(err instanceof Error ? err.message : String(err), { durationMs: 10000 });
      }
    };
    state.addEventListener("change", () => {
      task.state = state.value as TaskState;
      if (task.state === "open") {
        task.holder = "";
        holder.value = "";
      }
      void save();
    });
    holder.addEventListener("change", () => {
      task.holder = holder.value.trim();
      // Naming someone on an open task means they took it; clearing the name opens it again.
      if (task.holder && task.state === "open") task.state = "taken";
      if (!task.holder && task.state === "taken") task.state = "open";
      state.value = task.state;
      void save();
    });
    li.querySelector("[data-remove-task]")!.addEventListener("click", (e) =>
      void busy(e.currentTarget as HTMLButtonElement, async () => {
        await ctx.store.removeTask(plan, task);
        await ctx.refresh();
      })
    );
  });

  $(app, "#add-task").addEventListener("submit", (e) => {
    e.preventDefault();
    const f = new FormData(e.currentTarget as HTMLFormElement);
    const name = String(f.get("name") ?? "").trim();
    if (!name) return;
    void busy((e.currentTarget as HTMLFormElement).querySelector("button"), async () => {
      await ctx.store.saveTask(plan, {
        id: "", name, role: String(f.get("role") ?? ""), checklist: String(f.get("checklist") ?? "").split("\n").map((l) => l.trim()).filter(Boolean),
        position: plan.tasks.length + 1, state: "open", holder: "", holderWebId: "",
      });
      await ctx.refresh();
    });
  });

  // Reminders.
  app.querySelectorAll<HTMLElement>("[data-reminder]").forEach((li) => {
    const r = plan.reminders.find((x) => x.id === li.dataset.reminder)!;
    li.querySelector("[data-remove-reminder]")!.addEventListener("click", (e) =>
      void busy(e.currentTarget as HTMLButtonElement, async () => {
        await ctx.store.removeReminder(plan, r);
        await ctx.refresh();
      })
    );
  });
  $(app, "#add-reminder").addEventListener("submit", (e) => {
    e.preventDefault();
    const f = new FormData(e.currentTarget as HTMLFormElement);
    void busy((e.currentTarget as HTMLFormElement).querySelector("button"), async () => {
      await ctx.store.saveReminder(plan, { id: "", offsetDays: Number(f.get("days")) || 0, audience: String(f.get("audience")) as Audience, message: String(f.get("message") ?? "") });
      await ctx.refresh();
    });
  });

  // Attendance: saved on each change, in place.
  const att = $(app, "#attendance") as HTMLFormElement;
  att.addEventListener("change", () => {
    const f = new FormData(att);
    for (const [k] of ATT) plan.attendance[k] = Math.max(0, Math.trunc(Number(f.get(k)) || 0));
    ctx.store.saveAttendance(plan, plan.attendance).then(
      () => toast("Counts saved."),
      (err) => toast(err instanceof Error ? err.message : String(err), { durationMs: 10000 })
    );
  });
  att.addEventListener("submit", (e) => e.preventDefault());

  // Lessons.
  $(app, "#add-lesson").addEventListener("submit", (e) => {
    e.preventDefault();
    const f = new FormData(e.currentTarget as HTMLFormElement);
    const text = String(f.get("text") ?? "").trim();
    if (!text) return;
    void busy((e.currentTarget as HTMLFormElement).querySelector("button"), async () => {
      await ctx.store.saveLesson(plan, { id: "", text, task: String(f.get("task") ?? ""), by: String(f.get("by") ?? ""), state: "proposed" });
      await ctx.refresh();
    });
  });
  app.querySelectorAll<HTMLElement>("[data-lesson]").forEach((li) => {
    const lesson = plan.lessons.find((l) => l.id === li.dataset.lesson)!;
    li.querySelector("[data-apply-lesson]")?.addEventListener("click", (e) =>
      void busy(e.currentTarget as HTMLButtonElement, async () => {
        const tpl = ctx.data.templates.find((t) => t.id === ev.template);
        if (!tpl) return;
        // Template first: a lesson marked applied that never reached the template would be lost knowledge.
        await ctx.store.saveTemplate(applyLessonToTemplate(tpl, lesson));
        await ctx.store.saveLesson(plan, { ...lesson, state: "applied" });
        toast(`Added to the ${tpl.name} template.`);
        await ctx.refresh();
      })
    );
    li.querySelector("[data-dismiss-lesson]")?.addEventListener("click", (e) =>
      void busy(e.currentTarget as HTMLButtonElement, async () => {
        await ctx.store.saveLesson(plan, { ...lesson, state: "dismissed" });
        await ctx.refresh();
      })
    );
  });
}

registerRoute({ pattern: "/event/:id", render: renderEvent });
