/**
 * The activity report: events in a period with their counts, and a CSV for
 * VLAIO and other funders. The figures come from running the events, nothing
 * is counted by hand (PRD goal 5).
 */
import { dateInput, fromInputs } from "../model";
import { COLUMNS, reportRows, toCsv, type ReportRow } from "../report";
import { registerRoute, type Ctx } from "../routes";
import { ICON } from "../icons";
import { $, esc, renderFrame } from "../ui";

function table(rows: ReportRow[]): string {
  if (!rows.length) return `<p class="hint">No published events in this period.</p>`;
  const sum = (k: keyof ReportRow) => rows.reduce((n, r) => n + (r[k] as number), 0);
  return `
    <div class="ev-table-wrap">
      <table class="ev-table">
        <thead><tr>${COLUMNS.map(([, l]) => `<th scope="col">${esc(l)}</th>`).join("")}</tr></thead>
        <tbody>${rows.map((r) => `<tr>${COLUMNS.map(([k]) => `<td>${esc(String(r[k]))}</td>`).join("")}</tr>`).join("")}</tbody>
        <tfoot><tr>${COLUMNS.map(([k], i) => `<td>${i === 0 ? "Total" : typeof rows[0][k] === "number" ? sum(k) : ""}</td>`).join("")}</tr></tfoot>
      </table>
    </div>`;
}

function renderReport(ctx: Ctx): void {
  const now = new Date();
  const from = ctx.query.get("from") ?? `${now.getFullYear()}-01-01`;
  const to = ctx.query.get("to") ?? `${now.getFullYear()}-12-31`;
  const start = fromInputs(from, "00:00") ?? new Date(now.getFullYear(), 0, 1);
  const end = fromInputs(to, "23:59") ?? new Date(now.getFullYear(), 11, 31, 23, 59);
  const rows = reportRows(ctx.data.events, ctx.data.plans, start, end);
  const toClose = rows.filter((r) => r.status === "published").length;
  renderFrame(ctx, {
    title: "Report",
    section: "report",
    body: `
      <form id="period" class="field-pair ev-period">
        <div class="field"><label for="f-from">From</label><input id="f-from" name="from" type="date" value="${esc(from)}" /></div>
        <div class="field"><label for="f-to">To</label><input id="f-to" name="to" type="date" value="${esc(to)}" /></div>
      </form>
      ${toClose ? `<p class="notice">${toClose} event${toClose === 1 ? " is" : "s are"} not closed yet: check their counts before sending the report.</p>` : ""}
      ${table(rows)}
      ${rows.length ? `<p><button type="button" id="csv">${ICON.download}<span>Download CSV</span></button></p>` : ""}
      <p class="hint">Counts, not names: who came is not kept here. Volunteers are the different people who held a task.</p>`,
  });
  const form = $(ctx.app, "#period") as HTMLFormElement;
  form.addEventListener("change", () => {
    const f = new FormData(form);
    ctx.go(`/report?from=${encodeURIComponent(String(f.get("from")))}&to=${encodeURIComponent(String(f.get("to")))}`);
  });
  ctx.app.querySelector("#csv")?.addEventListener("click", () => {
    const blob = new Blob([toCsv(rows)], { type: "text/csv;charset=utf-8" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `events-${dateInput(start)}-${dateInput(end)}.csv`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  });
}

registerRoute({ pattern: "/report", render: renderReport });
