/**
 * The event list (PRD: "all events of the space with status"). Coming up is
 * the default; drafts, past events and a search over everything are one tap
 * away. Each row says what needs doing: a draft to approve, a task nobody
 * holds, a past event still to close.
 */
import type { EventRec } from "../model";
import { registerRoute, type Ctx } from "../routes";
import { ICON } from "../icons";
import { $, esc, eventHref, renderFrame, shortDay, stateBadge, stateOf } from "../ui";

function matches(ev: EventRec, q: string): boolean {
  if (!q) return true;
  const hay = [ev.title, ev.description, ev.placeName, ...ev.keywords].join(" ").toLowerCase();
  return q.toLowerCase().split(/\s+/).every((w) => hay.includes(w));
}

function row(ctx: Ctx, ev: EventRec): string {
  const plan = ctx.data.plans.get(ev.id);
  const tasks = plan?.tasks ?? [];
  const open = tasks.filter((t) => t.state !== "taken" && t.state !== "done").length;
  const sub = [
    ev.start ? ev.start.toLocaleTimeString(undefined, { hour: "2-digit", minute: "2-digit" }) : "",
    ev.placeName,
    tasks.length ? (open ? `${open} of ${tasks.length} tasks open` : `${tasks.length} tasks covered`) : "",
  ].filter(Boolean).join(" · ");
  return `
    <li class="item-row">
      <a class="item-link ev-row" href="${esc(eventHref(ev))}">
        <span class="ev-date">${esc(shortDay(ev.start))}</span>
        <span class="item-text">
          <span class="item-name${ev.status === "cancelled" ? " ev-cancelled" : ""}">${esc(ev.title || "Untitled event")}</span>
          <span class="item-sub">${esc(sub)}</span>
        </span>
        <span>${stateBadge(stateOf(ctx, ev))}</span>
      </a>
    </li>`;
}

function rows(ctx: Ctx, events: EventRec[], heading: string): string {
  const q = ctx.query.get("q") ?? "";
  const shown = events.filter((e) => matches(e, q));
  if (shown.length === 0) return q ? `<p class="hint">Nothing matches “${esc(q)}”.</p>` : `<p class="hint">Nothing here.</p>`;
  return `<h2 class="list-heading">${esc(q ? `Results (${shown.length})` : heading)}</h2>
    <ul class="items">${shown.map((e) => row(ctx, e)).join("")}</ul>`;
}

function empty(ctx: Ctx): string {
  const hasTemplates = ctx.data.templates.length > 0;
  return `
    <div class="empty-state stack">
      <h2>Plan your first event</h2>
      <p class="lead">Say what, when and where, pick a template, and the tasks, checklists and reminders are set up in one step. Everything is kept in your space's own pod.</p>
      <p class="ask-actions">
        <a class="button-link" href="#/new">${ICON.plus}<span>New event</span></a>
        ${hasTemplates ? "" : `<a class="button-link ghost" href="#/templates">${ICON.template}<span>Start from example templates</span></a>`}
      </p>
    </div>`;
}

function renderList(ctx: Ctx, opts: { title: string; section: string; heading: string; pick: (e: EventRec, now: Date) => boolean; newestFirst?: boolean }): void {
  const now = new Date();
  let events = ctx.data.events.filter((e) => opts.pick(e, now));
  if (opts.newestFirst) events = [...events].reverse();
  const body = ctx.data.events.length === 0 ? empty(ctx) : `<div id="rows">${rows(ctx, events, opts.heading)}</div>`;
  renderFrame(ctx, { title: opts.title, section: opts.section, fab: true, body });
  ctx.app.querySelector("#top-search")?.addEventListener("events-search", () => {
    const el = ctx.app.querySelector("#rows");
    if (el) $(ctx.app, "#rows").innerHTML = rows(ctx, events, opts.heading);
  });
}

const isPast = (e: EventRec, now: Date) => !!e.start && (e.end ?? e.start) < now;

registerRoute({
  pattern: "/",
  render: (ctx) => renderList(ctx, { title: "Coming up", section: "upcoming", heading: "Coming up", pick: (e, now) => e.publication !== "closed" && !isPast(e, now) }),
});
registerRoute({
  pattern: "/drafts",
  render: (ctx) => renderList(ctx, { title: "Drafts", section: "drafts", heading: "Drafts to approve", pick: (e) => e.publication === "draft" }),
});
registerRoute({
  pattern: "/past",
  render: (ctx) => renderList(ctx, { title: "Past", section: "past", heading: "Past events", pick: (e, now) => e.publication === "closed" || isPast(e, now), newestFirst: true }),
});
registerRoute({
  pattern: "/all",
  render: (ctx) => renderList(ctx, { title: "All events", section: "all", heading: "All events", pick: () => true }),
});
