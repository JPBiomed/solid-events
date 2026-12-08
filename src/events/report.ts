/**
 * The activity report: one row per event, figures collected while running it
 * (PRD goal 5: "the report figures as a by-product"). The CSV is what goes to
 * VLAIO and other funders; its exact columns are an open question in the PRD,
 * so they are kept in one place here.
 */
import { dateInput, timeInput, type EventRec, type Plan } from "./model";

export interface ReportRow {
  date: string;
  start: string;
  title: string;
  place: string;
  status: string;
  interested: number;
  going: number;
  attended: number;
  noShows: number;
  volunteers: number;
  tasksDone: number;
  tasksTotal: number;
  lessons: number;
}

export const COLUMNS: [keyof ReportRow, string][] = [
  ["date", "Date"],
  ["start", "Start"],
  ["title", "Event"],
  ["place", "Place"],
  ["status", "Status"],
  ["interested", "Interested"],
  ["going", "Going"],
  ["attended", "Attended"],
  ["noShows", "No-shows"],
  ["volunteers", "Volunteers"],
  ["tasksDone", "Tasks done"],
  ["tasksTotal", "Tasks"],
  ["lessons", "Lessons"],
];

export function reportRow(ev: EventRec, plan: Plan | undefined): ReportRow {
  const tasks = plan?.tasks ?? [];
  const holders = new Set(tasks.map((t) => (t.holderWebId || t.holder).trim().toLowerCase()).filter(Boolean));
  const a = plan?.attendance;
  return {
    date: dateInput(ev.start),
    start: timeInput(ev.start),
    title: ev.title,
    place: ev.placeName,
    status: ev.status === "cancelled" ? "cancelled" : ev.publication,
    interested: a?.interested ?? 0,
    going: a?.going ?? 0,
    attended: a?.attended ?? 0,
    noShows: a?.noShows ?? 0,
    volunteers: holders.size,
    tasksDone: tasks.filter((t) => t.state === "done").length,
    tasksTotal: tasks.length,
    lessons: plan?.lessons.length ?? 0,
  };
}

/** Events that started in [from, to], drafts left out. */
export function reportRows(events: EventRec[], plans: Map<string, Plan>, from: Date, to: Date): ReportRow[] {
  return events
    .filter((e) => e.publication !== "draft" && e.start && e.start >= from && e.start <= to)
    .sort((a, b) => a.start!.getTime() - b.start!.getTime())
    .map((e) => reportRow(e, plans.get(e.id)));
}

function cell(v: string | number): string {
  const s = String(v);
  // Quote when needed; a leading = + - @ is neutralised so a spreadsheet does not run it as a formula.
  const safe = /^[=+\-@]/.test(s) ? `'${s}` : s;
  return /[",;\n\r]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
}

export function toCsv(rows: ReportRow[]): string {
  const totals = (k: keyof ReportRow) => rows.reduce((n, r) => n + (r[k] as number), 0);
  const lines = [COLUMNS.map(([, label]) => cell(label)).join(",")];
  for (const r of rows) lines.push(COLUMNS.map(([k]) => cell(r[k])).join(","));
  lines.push(COLUMNS.map(([k], i) => (i === 0 ? "Total" : typeof rows[0]?.[k] === "number" ? String(totals(k)) : "")).join(","));
  return lines.join("\r\n") + "\r\n";
}
