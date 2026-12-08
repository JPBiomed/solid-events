import { describe, expect, it } from "vitest";
import { emptyEvent } from "./model";
import { EXAMPLES } from "./examples";
import { DemoStore } from "./store";

describe("store", () => {
  it("creates an event and its plan from a template, in the agreed layout", async () => {
    const store = new DemoStore();
    const tpl = await store.saveTemplate(EXAMPLES[0]);
    expect(tpl.id).toMatch(/^https:\/\/demo\.invalid\/events\/templates\/repair-cafe-[a-z0-9]{4}\.ttl#template$/);
    const ev = await store.createEvent({ ...emptyEvent(), title: "Repair café", start: new Date(2026, 11, 12, 14) }, tpl);
    expect(ev.id).toBe("https://demo.invalid/events/2026-12-12-repair-cafe.ttl#event");
    expect(ev.publication).toBe("draft");
    const { events, plans, templates } = await store.load();
    expect(events.map((e) => e.title)).toEqual(["Repair café"]);
    expect(templates).toHaveLength(1);
    const plan = plans.get(ev.id)!;
    expect(plan.doc).toBe("https://demo.invalid/events/2026-12-12-repair-cafe/tasks.ttl");
    expect(plan.tasks.map((t) => t.name)).toEqual(EXAMPLES[0].tasks.map((t) => t.name));
    expect(plan.tasks.every((t) => t.state === "open")).toBe(true);
    expect(plan.reminders).toHaveLength(EXAMPLES[0].reminders.length);
    expect(plan.notes).toEqual(EXAMPLES[0].notes);
  });

  it("never reuses an id, and keeps it when the date moves", async () => {
    const store = new DemoStore();
    const a = await store.createEvent({ ...emptyEvent(), title: "Open", start: new Date(2026, 0, 5, 10) }, null);
    const b = await store.createEvent({ ...emptyEvent(), title: "Open", start: new Date(2026, 0, 5, 14) }, null);
    expect(b.id).toBe(a.id.replace(".ttl#", "-2.ttl#"));
    const moved = await store.saveEvent({ ...a, start: new Date(2026, 0, 9, 10) });
    expect(moved.id).toBe(a.id);
  });

  it("changes one task without touching the others, and writes the feed", async () => {
    const store = new DemoStore();
    const tpl = await store.saveTemplate(EXAMPLES[2]);
    const ev = await store.createEvent({ ...emptyEvent(), title: "Intro", start: new Date(2026, 2, 1, 14) }, tpl);
    let plan = (await store.load()).plans.get(ev.id)!;
    await store.saveTask(plan, { ...plan.tasks[1], state: "taken", holder: "Ana" });
    plan = (await store.load()).plans.get(ev.id)!;
    expect(plan.tasks.map((t) => t.state)).toEqual(["open", "taken", "open"]);
    expect(plan.tasks[1].holder).toBe("Ana");
    expect(store.files.get(store.icsUrl)).not.toContain("SUMMARY:Intro");
    await store.saveEvent({ ...ev, publication: "published" });
    expect(store.files.get(store.icsUrl)).toContain("SUMMARY:Intro");
  });

  it("deletes the event with its plan", async () => {
    const store = new DemoStore();
    const ev = await store.createEvent({ ...emptyEvent(), title: "X", start: new Date(2026, 2, 1, 14) }, null);
    await store.deleteEvent(ev);
    expect([...store.docs.keys()]).toEqual([]);
  });
});
