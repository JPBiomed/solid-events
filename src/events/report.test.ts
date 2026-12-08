import { describe, expect, it } from "vitest";
import { emptyAttendance, emptyEvent, type Plan } from "./model";
import { reportRows, toCsv } from "./report";

describe("report", () => {
  const ev = { ...emptyEvent(), id: "e1", title: "=HYPERLINK(x)", start: new Date(2026, 5, 1, 14), publication: "closed" as const };
  const plan: Plan = {
    doc: "", event: "e1", notes: [], reminders: [], lessons: [],
    attendance: { ...emptyAttendance(), attended: 12, noShows: 2 },
    tasks: [
      { id: "", name: "A", role: "", checklist: [], position: 1, state: "done", holder: "Ana", holderWebId: "" },
      { id: "", name: "B", role: "", checklist: [], position: 2, state: "done", holder: "ana ", holderWebId: "" },
      { id: "", name: "C", role: "", checklist: [], position: 3, state: "open", holder: "", holderWebId: "" },
    ],
  };

  it("counts volunteers once each and leaves drafts out", () => {
    const rows = reportRows([ev, { ...ev, id: "e2", publication: "draft" }], new Map([["e1", plan]]), new Date(2026, 0, 1), new Date(2026, 11, 31));
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ attended: 12, noShows: 2, volunteers: 1, tasksDone: 2, tasksTotal: 3 });
  });

  it("writes a CSV a spreadsheet will not run as a formula", () => {
    const csv = toCsv(reportRows([ev], new Map([["e1", plan]]), new Date(2026, 0, 1), new Date(2026, 11, 31)));
    const lines = csv.trim().split("\r\n");
    expect(lines[0]).toMatch(/^Date,Start,Event/);
    expect(lines[1]).toContain("'=HYPERLINK(x)");
    expect(lines[2]).toMatch(/^Total,,,,,0,0,12,2,1,2,3,0$/);
  });
});
