/**
 * Templates: the space's know-how (PRD goal 4, "nothing is lost when people
 * change"). A template carries the tasks with their roles and checklists, the
 * reminder schedule, and the notes from last time. Every new event starts
 * from one; approved lessons flow back into it.
 *
 * The editor works on a copy in the tab and writes the whole template on
 * Save. Tasks and reminders are text areas with one entry per block, which
 * keeps the screen a plain form (no framework, no per-row state to lose).
 */
import { AUDIENCE_LABEL, emptyTemplate, type Audience, type Reminder, type Task, type Template } from "../model";
import { registerRoute, type Ctx } from "../routes";
import { EXAMPLES } from "../examples";
import { ICON } from "../icons";
import { $, busy, esc, field, renderFrame, templateByShortId, templateHref, toast } from "../ui";

function renderList(ctx: Ctx): void {
  const tpls = ctx.data.templates;
  const missing = EXAMPLES.filter((ex) => !tpls.some((t) => t.name.toLowerCase() === ex.name.toLowerCase()));
  renderFrame(ctx, {
    title: "Templates",
    section: "templates",
    actions: `<a class="button-link small" href="#/templates/new">${ICON.plus}<span>New template</span></a>`,
    body: `
      <p class="lead">What your space knows about running each kind of event: tasks, checklists, reminders and lessons. Kept in your pod, so a new fab manager starts with all of it.</p>
      ${tpls.length ? `<ul class="items">${tpls.map((t) => `
        <li class="item-row"><a class="item-link ev-row" href="${esc(templateHref(t))}">
          <span class="item-icon">${ICON.template}</span>
          <span class="item-text"><span class="item-name">${esc(t.name)}</span>
            <span class="item-sub">${t.tasks.length} tasks · ${t.reminders.length} reminders${t.notes.length ? ` · ${t.notes.length} notes` : ""}</span></span>
          <span></span>
        </a></li>`).join("")}</ul>` : ""}
      ${missing.length ? `
        <section class="card-section stack">
          <h2>Examples to start from</h2>
          <p class="hint">${missing.map((m) => esc(m.name)).join(", ")}. Add them, then make them your own.</p>
          <div><button type="button" id="add-examples">${ICON.plus}<span>Add ${missing.length === 1 ? "it" : `these ${missing.length}`}</span></button></div>
        </section>` : ""}`,
  });
  ctx.app.querySelector("#add-examples")?.addEventListener("click", (e) =>
    void busy(e.currentTarget as HTMLButtonElement, async () => {
      for (const ex of missing) await ctx.store.saveTemplate(ex);
      toast(`${missing.length} template${missing.length === 1 ? "" : "s"} added.`);
      await ctx.refresh();
    })
  );
}

// Tasks as text: blocks separated by a blank line; first line the name, "- " lines the checklist, other lines the role.
export function tasksToText(tasks: Task[]): string {
  return tasks.map((t) => [t.name, ...(t.role ? [t.role] : []), ...t.checklist.map((c) => `- ${c}`)].join("\n")).join("\n\n");
}

export function textToTasks(text: string): Task[] {
  return text
    .split(/\n\s*\n/)
    .map((block) => block.split("\n").map((l) => l.trim()).filter(Boolean))
    .filter((lines) => lines.length)
    .map((lines, i) => ({
      id: "",
      name: lines[0].replace(/^-\s*/, ""),
      role: lines.slice(1).filter((l) => !l.startsWith("-")).join(" "),
      checklist: lines.slice(1).filter((l) => l.startsWith("-")).map((l) => l.replace(/^-\s*/, "")),
      position: i + 1,
      state: "open" as const,
      holder: "",
      holderWebId: "",
    }));
}

const AUD_WORD: Record<Audience, string> = { openTasks: "open", taskHolders: "holders", crew: "crew", participants: "participants" };

// Reminders as text: one per line, "-14 open: message". Day offset, who (open, holders, crew, participants), message.
export function remindersToText(rs: Reminder[]): string {
  return rs.map((r) => `${r.offsetDays} ${AUD_WORD[r.audience]}: ${r.message}`).join("\n");
}

export function textToReminders(text: string): Reminder[] {
  const byWord = Object.fromEntries(Object.entries(AUD_WORD).map(([k, v]) => [v, k as Audience]));
  return text
    .split("\n")
    .map((l) => l.trim())
    .filter(Boolean)
    .map((l) => {
      const m = l.match(/^([+-]?\d+)\s*(open|holders|crew|participants)?\s*:?\s*(.*)$/i);
      if (!m) return { id: "", offsetDays: 0, audience: "crew" as Audience, message: l };
      return { id: "", offsetDays: Number(m[1]), audience: byWord[(m[2] ?? "crew").toLowerCase()] ?? "crew", message: m[3] };
    });
}

function renderEditor(ctx: Ctx, tpl: Template, isNew: boolean): void {
  const back = isNew ? "#/templates" : templateHref(tpl);
  renderFrame(ctx, {
    title: isNew ? "New template" : tpl.name,
    back: "#/templates",
    section: "templates",
    actions: isNew ? "" : `<a class="button-link small" href="#/new?template=${encodeURIComponent(tpl.id)}">${ICON.plus}<span>New event from it</span></a>
      <button type="button" class="ghost small" id="delete">${ICON.trash}<span>Delete</span></button>`,
    body: `
      <form id="tpl-form" class="stack item-form" novalidate>
        ${field("Template name", "name", tpl.name, 'required placeholder="Repair café"')}
        <div class="field-pair">
          ${field("Event title", "title", tpl.title, 'placeholder="Repair café"')}
          ${field("Length (minutes)", "duration", String(tpl.durationMinutes), 'type="number" min="0" step="15"')}
        </div>
        <div class="field"><label for="f-description">Event description</label><textarea id="f-description" name="description" rows="3">${esc(tpl.description)}</textarea></div>
        ${field("Activities", "keywords", tpl.keywords.join(", "), 'placeholder="repair"')}
        <div class="field"><label for="f-tasks">Tasks</label>
          <p class="hint">One task per block, blocks separated by an empty line. First line: the task. Next: what the person does. Lines starting with “-”: the checklist.</p>
          <textarea id="f-tasks" name="tasks" rows="14" class="ev-mono">${esc(tasksToText(tpl.tasks))}</textarea></div>
        <div class="field"><label for="f-reminders">Reminders</label>
          <p class="hint">One per line: days from the event (−14 is two weeks before, 1 the day after), who (${Object.values(AUD_WORD).join(", ")}), then the message. ${Object.entries(AUD_WORD).map(([k, v]) => `“${v}”: ${AUDIENCE_LABEL[k as Audience].toLowerCase()}`).join("; ")}.</p>
          <textarea id="f-reminders" name="reminders" rows="6" class="ev-mono">${esc(remindersToText(tpl.reminders))}</textarea></div>
        <div class="field"><label for="f-notes">Notes from past events</label>
          <p class="hint">Shown on every new event from this template. Lessons you approve on an event are added here or to a task's checklist.</p>
          <textarea id="f-notes" name="notes" rows="4">${esc(tpl.notes.join("\n"))}</textarea></div>
        <div class="form-save">
          <a class="button-link ghost" href="${esc(back)}">Cancel</a>
          <button type="submit" id="save">Save</button>
        </div>
      </form>
      <dialog class="sheet" id="confirm-delete">
        <form method="dialog" class="stack">
          <h2>Delete the ${esc(tpl.name)} template?</h2>
          <p class="hint">Events made from it keep their tasks. Its notes and checklists are gone.</p>
          <div class="sheet-actions"><button type="button" class="ghost" data-close>Keep it</button><button type="submit" id="confirm">Delete</button></div>
        </form>
      </dialog>`,
  });
  const form = $(ctx.app, "#tpl-form") as HTMLFormElement;
  form.addEventListener("submit", (e) => {
    e.preventDefault();
    const f = new FormData(form);
    const s = (k: string) => String(f.get(k) ?? "").trim();
    const name = form.elements.namedItem("name") as HTMLInputElement;
    if (!s("name")) {
      name.setCustomValidity("Give the template a name.");
      name.reportValidity();
      name.addEventListener("input", () => name.setCustomValidity(""), { once: true });
      return;
    }
    const next: Template = {
      ...tpl,
      name: s("name"),
      title: s("title"),
      durationMinutes: Math.max(0, Number(s("duration")) || 0),
      description: s("description"),
      keywords: s("keywords").split(",").map((k) => k.trim()).filter(Boolean),
      tasks: textToTasks(String(f.get("tasks") ?? "")),
      reminders: textToReminders(String(f.get("reminders") ?? "")),
      notes: s("notes").split("\n").map((n) => n.trim()).filter(Boolean),
    };
    void busy($(ctx.app, "#save") as HTMLButtonElement, async () => {
      const saved = await ctx.store.saveTemplate(next);
      toast("Template saved.");
      ctx.go(templateHref(saved).slice(1));
    });
  });
  if (!isNew) {
    const dialog = $(ctx.app, "#confirm-delete") as HTMLDialogElement;
    $(ctx.app, "#delete").addEventListener("click", () => dialog.showModal());
    dialog.querySelector("[data-close]")!.addEventListener("click", () => dialog.close());
    dialog.querySelector("form")!.addEventListener("submit", (e) => {
      e.preventDefault();
      void busy($(ctx.app, "#confirm") as HTMLButtonElement, async () => {
        await ctx.store.deleteTemplate(tpl);
        dialog.close();
        toast("Template deleted.");
        ctx.go("/templates");
      });
    });
  }
}

registerRoute({ pattern: "/templates", render: renderList });
registerRoute({ pattern: "/templates/new", render: (ctx) => renderEditor(ctx, emptyTemplate(), true) });
registerRoute({
  pattern: "/template/:id",
  render: (ctx) => {
    const tpl = templateByShortId(ctx, ctx.params.id);
    if (!tpl) {
      renderFrame(ctx, { title: "Not found", body: `<p class="lead">This template may have been deleted.</p><p><a href="#/templates">Back to the templates</a></p>` });
      return;
    }
    renderEditor(ctx, tpl, false);
  },
});
