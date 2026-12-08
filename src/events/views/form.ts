/**
 * New event and edit event.
 *
 * "New" asks only what, when and where, plus the template (PRD story: "I
 * create a repair café by typing what, when and where and picking a
 * template"). Everything else (price, age, registration link, machines) is one
 * tap away under "More details". A new event is always a draft: publishing is
 * its own, deliberate step on the event's page.
 */
import { addDays, dateInput, emptyEvent, fromInputs, timeInput, type EventRec, type Template } from "../model";
import { registerRoute, type Ctx } from "../routes";
import { ICON } from "../icons";
import { $, busy, esc, eventByShortId, eventHref, field, renderFrame, toast } from "../ui";

function templatePicker(ctx: Ctx, current: string): string {
  const tpls = ctx.data.templates;
  if (!tpls.length) {
    return `<p class="hint">No templates yet. <a href="#/templates">Add the example templates</a> to get tasks and reminders set up for you.</p>`;
  }
  return `<fieldset class="kind-pick ev-template-pick">
      <legend class="group-label">Template</legend>
      ${tpls.map((t) => `<label class="check-row"><input type="radio" name="template" value="${esc(t.id)}"${t.id === current ? " checked" : ""} /> ${esc(t.name)}</label>`).join("")}
      <label class="check-row"><input type="radio" name="template" value=""${current ? "" : " checked"} /> None</label>
    </fieldset>`;
}

function renderForm(ctx: Ctx, ev: EventRec, opts: { isNew: boolean; cancelHref: string; template?: string }): string {
  const more = Boolean(ev.registrationUrl || ev.ageRange || ev.price || ev.free !== null || ev.keywords.length || ev.machines.length || ev.space || ev.image);
  const defaultDate = ev.start ?? (opts.isNew ? addDays(new Date(), 14) : undefined);
  return `
    <form id="event-form" class="stack item-form" novalidate>
      ${opts.isNew ? templatePicker(ctx, opts.template ?? "") : ""}
      ${field("What", "title", ev.title, 'required placeholder="Repair café"')}
      <div class="field-pair">
        ${field("Date", "date", dateInput(defaultDate), 'type="date" required')}
        <div class="field-pair">
          ${field("From", "start", ev.start ? timeInput(ev.start) : "14:00", 'type="time" required')}
          ${field("To", "end", ev.end ? timeInput(ev.end) : "", 'type="time"')}
        </div>
      </div>
      ${field("Where", "placeName", ev.placeName, 'placeholder="The library, first floor"')}
      ${field("Address", "placeAddress", ev.placeAddress, 'placeholder="Street 1, 9000 Gent"')}
      <div class="field"><label for="f-description">Description</label><textarea id="f-description" name="description" rows="4">${esc(ev.description)}</textarea></div>
      <details class="more-details"${more ? " open" : ""}>
        <summary>More details</summary>
        <div class="stack">
          <fieldset class="kind-pick">
            <legend class="group-label">Price</legend>
            <label class="check-row"><input type="radio" name="free" value="yes"${ev.free === true ? " checked" : ""} /> Free</label>
            <label class="check-row"><input type="radio" name="free" value="no"${ev.free === false ? " checked" : ""} /> Paid</label>
            <label class="check-row"><input type="radio" name="free" value=""${ev.free === null ? " checked" : ""} /> Not said</label>
          </fieldset>
          <div class="field-pair">
            ${field("Price (EUR)", "price", ev.price, 'inputmode="decimal" placeholder="5"')}
            ${field("Ages", "ageRange", ev.ageRange, 'placeholder="10-14, 12+"')}
          </div>
          ${field("Sign-up link", "registrationUrl", ev.registrationUrl, 'type="url" placeholder="https://…"')}
          ${field("Activities", "keywords", ev.keywords.join(", "), 'placeholder="repair, 3D printing"')}
          <div class="field"><label for="f-machines">Machines and tools used</label>
            <textarea id="f-machines" name="machines" rows="2" placeholder="One link per line, such as an item in Inventory">${esc(ev.machines.join("\n"))}</textarea></div>
          ${field("Space on the map", "space", ev.space, 'type="url" placeholder="The space’s address on Maps of Making"')}
          ${field("Picture", "image", ev.image, 'type="url" placeholder="https://…"')}
        </div>
      </details>
      <p class="hint">${ICON.lock} ${opts.isNew ? "Saved as a draft in your pod. Nothing is public until you publish it." : ev.publication === "draft" ? "A draft: nothing is public until you publish it." : "Published: calendars pick up the change within minutes."}</p>
      <div class="form-save">
        <a class="button-link ghost" href="${esc(opts.cancelHref)}">Cancel</a>
        <button type="submit" id="save">${opts.isNew ? "Create draft" : "Save"}</button>
      </div>
    </form>`;
}

/** Reads the form into the event. Returns null (and marks the field) when something required is missing. */
function readForm(form: HTMLFormElement, ev: EventRec): EventRec | null {
  const f = new FormData(form);
  const s = (k: string) => String(f.get(k) ?? "").trim();
  const title = form.elements.namedItem("title") as HTMLInputElement;
  if (!s("title")) {
    title.setCustomValidity("Give the event a name.");
    title.reportValidity();
    title.addEventListener("input", () => title.setCustomValidity(""), { once: true });
    return null;
  }
  const start = fromInputs(s("date"), s("start"));
  if (!start) {
    const d = form.elements.namedItem("date") as HTMLInputElement;
    d.setCustomValidity("Pick a date and a start time.");
    d.reportValidity();
    d.addEventListener("input", () => d.setCustomValidity(""), { once: true });
    return null;
  }
  let end = s("end") ? fromInputs(s("date"), s("end")) : undefined;
  // An end before the start means it runs past midnight.
  if (end && end <= start) end = addDays(end, 1);
  const free = s("free");
  return {
    ...ev,
    title: s("title"),
    start,
    end,
    placeName: s("placeName"),
    placeAddress: s("placeAddress"),
    description: s("description"),
    free: free === "yes" ? true : free === "no" ? false : null,
    price: s("price"),
    ageRange: s("ageRange"),
    registrationUrl: s("registrationUrl"),
    keywords: s("keywords").split(",").map((k) => k.trim()).filter(Boolean),
    machines: s("machines").split(/\s+/).filter(Boolean),
    space: s("space"),
    image: s("image"),
  };
}

/** Fills empty fields from the template as one is picked, without overwriting what was typed. */
function wireTemplatePick(ctx: Ctx, form: HTMLFormElement): void {
  const set = (name: string, value: string) => {
    const el = form.elements.namedItem(name) as HTMLInputElement | HTMLTextAreaElement | null;
    if (el && (!el.value || el.dataset.fromTemplate === "1")) {
      el.value = value;
      el.dataset.fromTemplate = "1";
    }
  };
  const apply = (tpl: Template | undefined) => {
    if (!tpl) return;
    set("title", tpl.title || tpl.name);
    set("description", tpl.description);
    set("keywords", tpl.keywords.join(", "));
    const start = (form.elements.namedItem("start") as HTMLInputElement).value;
    if (/^\d{2}:\d{2}$/.test(start) && tpl.durationMinutes) {
      const [h, m] = start.split(":").map(Number);
      const total = h * 60 + m + tpl.durationMinutes;
      set("end", `${String(Math.floor(total / 60) % 24).padStart(2, "0")}:${String(total % 60).padStart(2, "0")}`);
    }
  };
  form.querySelectorAll<HTMLInputElement>('input[name="template"]').forEach((r) =>
    r.addEventListener("change", () => apply(ctx.data.templates.find((t) => t.id === r.value)))
  );
  form.querySelectorAll<HTMLInputElement>("input, textarea").forEach((el) =>
    el.addEventListener("input", () => delete el.dataset.fromTemplate)
  );
  const checked = form.querySelector<HTMLInputElement>('input[name="template"]:checked');
  if (checked?.value) apply(ctx.data.templates.find((t) => t.id === checked.value));
}

function renderNew(ctx: Ctx): void {
  const pre = ctx.query.get("template") ?? "";
  const preset = ctx.data.templates.find((t) => t.id === pre || t.id.includes(`/${pre}.ttl`));
  const ev = { ...emptyEvent(), title: ctx.query.get("title") ?? "" };
  renderFrame(ctx, { title: "New event", back: "#/", body: renderForm(ctx, ev, { isNew: true, cancelHref: "#/", template: preset?.id ?? ctx.data.templates[0]?.id }) });
  const form = $(ctx.app, "#event-form") as HTMLFormElement;
  wireTemplatePick(ctx, form);
  form.addEventListener("submit", (e) => {
    e.preventDefault();
    const next = readForm(form, ev);
    if (!next) return;
    const tplId = (form.querySelector<HTMLInputElement>('input[name="template"]:checked')?.value) ?? "";
    const tpl = ctx.data.templates.find((t) => t.id === tplId) ?? null;
    void busy($(ctx.app, "#save") as HTMLButtonElement, async () => {
      const saved = await ctx.store.createEvent(next, tpl);
      toast(tpl ? `Draft created with ${tpl.tasks.length} tasks and ${tpl.reminders.length} reminders.` : "Draft created.");
      ctx.go(eventHref(saved).slice(1));
    });
  });
}

function renderEdit(ctx: Ctx): void {
  const ev = eventByShortId(ctx, ctx.params.id);
  if (!ev) {
    renderFrame(ctx, { title: "Not found", body: `<p class="lead">This event may have been deleted.</p><p><a href="#/">Back to the events</a></p>` });
    return;
  }
  const back = eventHref(ev);
  renderFrame(ctx, { title: `Edit ${ev.title}`, back, body: renderForm(ctx, ev, { isNew: false, cancelHref: back }) });
  const form = $(ctx.app, "#event-form") as HTMLFormElement;
  form.addEventListener("submit", (e) => {
    e.preventDefault();
    const next = readForm(form, ev);
    if (!next) return;
    // A moved date on a published event is a reschedule the calendar should show as such.
    const moved = ev.publication !== "draft" && ev.start && next.start && ev.start.getTime() !== next.start.getTime() && ev.status === "scheduled";
    void busy($(ctx.app, "#save") as HTMLButtonElement, async () => {
      await ctx.store.saveEvent(moved ? { ...next, status: "rescheduled" } : next);
      toast(moved ? "Saved, and marked as moved to a new date." : "Saved.");
      ctx.go(back.slice(1));
    });
  });
}

registerRoute({ pattern: "/new", render: renderNew });
registerRoute({ pattern: "/event/:id/edit", render: renderEdit });
