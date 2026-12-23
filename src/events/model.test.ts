import { describe, expect, it } from "vitest";
import { addStringNoLocale, addUrl, createSolidDataset, createThing, addLiteral, setThing } from "@inrupt/solid-client";
import {
  applyEvent, applyLessonToTemplate, datasetToEvent, emptyEvent, emptyTemplate, eventSubject, fromInputs, listState,
  planDocOf, readDateTime, slugify, toOffsetIso, type Plan,
} from "./model";
import { MOM, MOM_OLD, SCHEMA, XSD } from "./vocab";

const lit = (value: string) => ({ termType: "Literal", value, language: "", datatype: { termType: "NamedNode", value: XSD("dateTime") } }) as Parameters<typeof addLiteral>[2];

describe("dates", () => {
  it("writes the local time with its offset, as the calendar app reads it", () => {
    const d = new Date(2026, 11, 12, 14, 0);
    const s = toOffsetIso(d);
    expect(s).toMatch(/^2026-12-12T14:00:00[+-]\d{2}:\d{2}$/);
    expect(new Date(s).getTime()).toBe(d.getTime());
  });

  it("reads an offset the right way round (solid-client's getDatetime did not)", () => {
    const t = addLiteral(createThing({ url: "https://x.test/e.ttl#event" }), SCHEMA("startDate"), lit("2026-12-12T14:00:00+01:00"));
    expect(readDateTime(t, SCHEMA("startDate"))!.toISOString()).toBe("2026-12-12T13:00:00.000Z");
  });

  it("refuses incomplete form input", () => {
    expect(fromInputs("2026-12-12", "")).toBeUndefined();
    expect(fromInputs("2026-12-12", "14:30")!.getHours()).toBe(14);
  });
});

describe("event", () => {
  const doc = "https://pod.test/events/2026-12-12-repair-cafe.ttl";
  const ev = {
    ...emptyEvent(), id: eventSubject(doc), title: "Repair café", start: new Date(2026, 11, 12, 14), end: new Date(2026, 11, 12, 17),
    placeName: "Library", placeAddress: "Kouter 1", price: "5", free: false, keywords: ["repair", "repair", " textile "], publication: "published" as const,
  };

  it("round-trips, with #place and #offer", () => {
    let ds = createSolidDataset();
    const things = applyEvent(null, ev, { now: new Date(2026, 11, 1), organizer: "https://pod.test/profile/card#me" });
    for (const t of things) ds = setThing(ds, t);
    expect(things.map((t) => t.url.split("#")[1])).toEqual(["event", "place", "offer"]);
    const back = datasetToEvent(ds, doc)!;
    expect(back).toMatchObject({ title: "Repair café", placeName: "Library", placeAddress: "Kouter 1", price: "5", free: false, publication: "published", status: "scheduled", keywords: ["repair", "textile"] });
    expect(back.start!.getTime()).toBe(ev.start.getTime());
    expect(back.organizer).toBe("https://pod.test/profile/card#me");
  });

  it("keeps what other apps wrote on #event", () => {
    let t = applyEvent(null, ev, { now: new Date() })[0];
    t = addLiteral(t, "https://uitdatabank.test/id", lit("2026-01-01T00:00:00Z"));
    const again = applyEvent(t, { ...ev, title: "Repair café XL" }, { now: new Date() })[0];
    expect(again.predicates["https://uitdatabank.test/id"]).toBeDefined();
  });

  // Events saved before December 2026 use a placeholder address for mom:.
  // Read without it, every published event would turn into a draft.
  it("reads events saved with the old mom: address, and saves them with the real one", () => {
    let t = createThing({ url: ev.id });
    t = addStringNoLocale(t, MOM_OLD("publicationStatus"), "published");
    t = addUrl(t, MOM_OLD("space"), "https://map.test/space/1");
    t = addUrl(t, MOM_OLD("machine"), "https://pod.test/inventory/items/laser.ttl#it");
    const read = datasetToEvent(setThing(createSolidDataset(), t), doc)!;
    expect(read).toMatchObject({ publication: "published", space: "https://map.test/space/1", machines: ["https://pod.test/inventory/items/laser.ttl#it"] });

    // Unlinking the space must not bring the old one back.
    const saved = applyEvent(t, { ...read, space: "" }, { now: new Date() })[0];
    for (const term of ["publicationStatus", "space", "machine"]) expect(saved.predicates[MOM_OLD(term)]).toBeUndefined();
    expect(saved.predicates[MOM("publicationStatus")]).toBeDefined();
    expect(saved.predicates[MOM("machine")]).toBeDefined();
    expect(datasetToEvent(setThing(createSolidDataset(), saved), doc)!.space).toBe("");
  });

  it("names the place even when only the space is known", () => {
    const things = applyEvent(null, { ...ev, placeName: "", placeAddress: "", space: "https://map.test/space/1" }, { now: new Date() });
    expect(things[1].predicates[SCHEMA("name")]).toBeDefined();
  });

  it("derives 'needs a helper' from the tasks, never stores it", () => {
    const future = { ...ev, start: new Date(Date.now() + 86400_000), end: undefined };
    const plan = { tasks: [{ state: "open" }] } as unknown as Plan;
    expect(listState(future, plan)).toBe("needsHelper");
    expect(listState({ ...future, publication: "draft" }, plan)).toBe("draft");
    expect(listState({ ...future, status: "cancelled" }, plan)).toBe("cancelled");
  });
});

describe("ids and lessons", () => {
  it("slugs titles and puts the plan in the event's own folder", () => {
    expect(slugify("Repair café, 12 Dec!")).toBe("repair-cafe-12-dec");
    expect(planDocOf("https://pod.test/events/2026-12-12-x.ttl#event")).toBe("https://pod.test/events/2026-12-12-x/tasks.ttl");
  });

  it("puts a lesson about a task on its checklist, any other in the notes", () => {
    const tpl = { ...emptyTemplate(), tasks: [{ id: "", name: "Logistics", role: "", checklist: ["Tables"], position: 1, state: "open" as const, holder: "", holderWebId: "" }] };
    const a = applyLessonToTemplate(tpl, { id: "", text: "Four extension cords", task: "logistics", by: "", state: "proposed" });
    expect(a.tasks[0].checklist).toEqual(["Tables", "Four extension cords"]);
    const b = applyLessonToTemplate(tpl, { id: "", text: "Open sign-ups earlier", task: "", by: "", state: "proposed" });
    expect(b.notes).toEqual(["Open sign-ups earlier"]);
  });
});
