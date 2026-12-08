/**
 * The frame every screen sits in, and the small pieces screens share.
 *
 * The same frame as Contacts and Inventory, so the sibling apps feel like one
 * family: a search bar on top, a side menu that becomes a drawer on a phone,
 * and a round "+" in reach of the thumb.
 */
import { focusView } from "../ui/a11y";
import { esc, toast } from "../ui/patterns";
import { renderThemeButton } from "../ui/theme";
import { APP_NAME } from "../config";
import { ICON } from "./icons";
import { LIST_STATE_LABEL, listState, type EventRec, type ListState, type Template } from "./model";
import { shortId, type Ctx } from "./routes";

export { esc, toast };

export function $(root: ParentNode, selector: string): HTMLElement {
  const el = root.querySelector<HTMLElement>(selector);
  if (!el) throw new Error(`Missing ${selector}`);
  return el;
}

export function eventHref(ev: EventRec): string {
  return `#/event/${encodeURIComponent(shortId(ev.id))}`;
}

export function templateHref(tpl: Template): string {
  return `#/template/${encodeURIComponent(shortId(tpl.id))}`;
}

export function eventByShortId(ctx: Ctx, id: string): EventRec | undefined {
  return ctx.data.events.find((e) => shortId(e.id) === id);
}

export function templateByShortId(ctx: Ctx, id: string): Template | undefined {
  return ctx.data.templates.find((t) => shortId(t.id) === id);
}

export function stateOf(ctx: Ctx, ev: EventRec): ListState {
  return listState(ev, ctx.data.plans.get(ev.id) ?? null);
}

/** A status pill. Class names carry the screen's prefix (CLAUDE.md: class names are the only namespacing). */
export function stateBadge(state: ListState): string {
  return `<span class="ev-badge ev-badge-${state}">${esc(LIST_STATE_LABEL[state])}</span>`;
}

const dayFmt = new Intl.DateTimeFormat(undefined, { weekday: "short", day: "numeric", month: "short" });
const longFmt = new Intl.DateTimeFormat(undefined, { weekday: "long", day: "numeric", month: "long", year: "numeric" });
const timeFmt = new Intl.DateTimeFormat(undefined, { hour: "2-digit", minute: "2-digit" });

export function shortDay(d?: Date): string {
  return d ? dayFmt.format(d) : "No date yet";
}

/** "Saturday 12 December 2026, 14:00–17:00". */
export function when(ev: EventRec): string {
  if (!ev.start) return "No date yet";
  const end = ev.end && ev.end.toDateString() === ev.start.toDateString() ? `–${timeFmt.format(ev.end)}` : ev.end ? ` to ${longFmt.format(ev.end)}` : "";
  return `${longFmt.format(ev.start)}, ${timeFmt.format(ev.start)}${end}`;
}

export function fullDate(d: Date): string {
  return longFmt.format(d);
}

function navItem(href: string, icon: string, label: string, current: boolean, count?: number): string {
  return `<a class="side-item${current ? " is-side-current" : ""}" href="${esc(href)}"${current ? ' aria-current="page"' : ""}>
    ${icon}<span class="side-label">${esc(label)}</span>${count ? `<span class="side-count">${count}</span>` : ""}</a>`;
}

/**
 * Renders a screen in the app's frame. `section` marks the side-menu entry
 * that is current; `fab` shows the round "+".
 */
export function renderFrame(
  ctx: Ctx,
  opts: { title: string; body: string; section?: string; fab?: boolean; titleHidden?: boolean; actions?: string; back?: string }
): void {
  const { events, templates } = ctx.data;
  const q = ctx.query.get("q") ?? "";
  const s = opts.section ?? "";
  const now = new Date();
  const upcoming = events.filter((e) => e.publication !== "closed" && (!e.start || (e.end ?? e.start) >= now)).length;
  const drafts = events.filter((e) => e.publication === "draft").length;
  const toClose = events.filter((e) => stateOf(ctx, e) === "past").length;
  ctx.app.innerHTML = `
    <div class="ev-shell">
      <header class="top-bar">
        <button type="button" class="ghost icon-button" id="menu-toggle" aria-label="Menu" aria-expanded="false" aria-controls="side">${ICON.menu}</button>
        <a class="brand" href="#/">${ICON.calendar}<span>${esc(APP_NAME)}</span></a>
        <form class="top-search" role="search" id="top-search">
          ${ICON.search}
          <input type="search" name="q" value="${esc(q)}" placeholder="Search events" aria-label="Search events" autocomplete="off" />
        </form>
        ${renderThemeButton()}
      </header>
      <nav class="side" id="side" aria-label="Sections">
        <a class="create-button" href="#/new">${ICON.plus}<span>New event</span></a>
        ${navItem("#/", ICON.calendar, "Coming up", s === "upcoming", upcoming)}
        ${navItem("#/drafts", ICON.edit, "Drafts", s === "drafts", drafts)}
        ${navItem("#/past", ICON.clock, "Past", s === "past", toClose)}
        <div class="side-heading"><span>Know-how</span></div>
        ${navItem("#/templates", ICON.template, "Templates", s === "templates", templates.length)}
        ${navItem("#/report", ICON.report, "Report", s === "report")}
      </nav>
      <div class="side-scrim" id="side-scrim" hidden></div>
      <main class="ev-main stack">
        <div class="title-row">
          ${opts.back ? `<a class="ghost icon-button back-link" href="${esc(opts.back)}" aria-label="Back">${ICON.back}</a>` : ""}
          <h1 data-view-title tabindex="-1"${opts.titleHidden ? ' class="visually-hidden"' : ""}>${esc(opts.title)}</h1>
          ${opts.titleHidden ? `<span class="title-spacer"></span>` : ""}
          ${opts.actions ? `<div class="title-actions">${opts.actions}</div>` : ""}
        </div>
        ${opts.body}
      </main>
      ${opts.fab ? `<a class="fab" href="#/new" aria-label="New event">${ICON.plus}</a>` : ""}
    </div>`;
  wireFrame(ctx);
  focusView(ctx.app);
  if (ctx.query.get("q")) {
    const input = ctx.app.querySelector<HTMLInputElement>("#top-search input");
    input?.focus();
    input?.setSelectionRange(input.value.length, input.value.length);
  }
}

function wireFrame(ctx: Ctx): void {
  const app = ctx.app;
  const side = $(app, "#side");
  const scrim = $(app, "#side-scrim");
  const toggle = $(app, "#menu-toggle");
  const setOpen = (open: boolean) => {
    side.classList.toggle("is-side-open", open);
    scrim.hidden = !open;
    toggle.setAttribute("aria-expanded", String(open));
  };
  toggle.addEventListener("click", () => setOpen(!side.classList.contains("is-side-open")));
  scrim.addEventListener("click", () => setOpen(false));

  const search = $(app, "#top-search") as HTMLFormElement;
  const input = search.querySelector("input")!;
  search.addEventListener("submit", (e) => {
    e.preventDefault();
    input.blur();
  });
  input.addEventListener("input", () => {
    const q = input.value.trim();
    // Search lists every event; replaceState so typing doesn't fill the history.
    const target = `#/all${q ? `?q=${encodeURIComponent(q)}` : ""}`;
    if (!location.hash.startsWith("#/all")) {
      location.hash = target.slice(1);
      return;
    }
    history.replaceState(null, "", target);
    ctx.query = new URLSearchParams(q ? `q=${q}` : "");
    search.dispatchEvent(new CustomEvent("events-search"));
  });
}

/** Runs a save, keeps the button busy meanwhile, reports failure in a toast. */
export async function busy(button: HTMLButtonElement | null, work: () => Promise<void>): Promise<void> {
  const label = button?.innerHTML;
  if (button) {
    button.disabled = true;
    button.setAttribute("aria-busy", "true");
  }
  try {
    await work();
  } catch (err) {
    console.error(err);
    toast(err instanceof Error ? err.message : String(err), { durationMs: 10000 });
  } finally {
    if (button && button.isConnected) {
      button.disabled = false;
      button.removeAttribute("aria-busy");
      if (label !== undefined) button.innerHTML = label;
    }
  }
}

/** One `<input>` in a `.field`. */
export function field(label: string, name: string, value: string, extra = ""): string {
  return `<div class="field"><label for="f-${name}">${esc(label)}</label><input id="f-${name}" name="${name}" value="${esc(value)}" ${extra} /></div>`;
}
