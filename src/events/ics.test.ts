import { describe, expect, it } from "vitest";
import { buildIcs, fold, icsText } from "./ics";
import { emptyEvent } from "./model";

describe("ics", () => {
  it("escapes text and folds long lines by UTF-8 bytes", () => {
    expect(icsText("a,b;c\\d\ne")).toBe("a\\,b\\;c\\\\d\\ne");
    const folded = fold(`DESCRIPTION:${"é".repeat(60)}`);
    for (const line of folded.split("\r\n")) expect(new TextEncoder().encode(line).length).toBeLessThanOrEqual(75);
    expect(folded.split("\r\n").map((l, i) => (i ? l.slice(1) : l)).join("")).toBe(`DESCRIPTION:${"é".repeat(60)}`);
  });

  it("lists published and closed events, never drafts", () => {
    const base = { ...emptyEvent(), start: new Date(Date.UTC(2026, 11, 12, 13)) };
    const ics = buildIcs([
      { ...base, id: "https://p.test/events/a.ttl#event", title: "Published", publication: "published" },
      { ...base, id: "https://p.test/events/b.ttl#event", title: "Draft", publication: "draft" },
      { ...base, id: "https://p.test/events/c.ttl#event", title: "Cancelled", publication: "published", status: "cancelled" },
    ], { name: "Events", now: new Date(Date.UTC(2026, 11, 1)) });
    expect(ics).toContain("SUMMARY:Published");
    expect(ics).not.toContain("SUMMARY:Draft");
    expect(ics).toContain("UID:https://p.test/events/c.ttl");
    expect(ics).toContain("STATUS:CANCELLED");
    expect(ics).toContain("DTSTART:20261212T130000Z");
    expect(ics).toContain("DTEND:20261212T150000Z");
    expect(ics.endsWith("END:VCALENDAR\r\n")).toBe(true);
  });
});
