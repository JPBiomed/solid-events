/**
 * `events/events.ics`: the published events as an iCalendar feed, rewritten
 * by the app after every change to an event, so anyone can subscribe from any
 * calendar app without waiting for the federated calendar's harvester (PRD:
 * "ICS feed: app writes"). Opening it to the public is done in Backoffice,
 * like everything else.
 *
 * Only RFC 5545's plain subset: no recurrence (the calendar PRD lists rules as
 * a risk), times in UTC so no VTIMEZONE block is needed.
 */
import { docOf, type EventRec } from "./model";

const STATUS: Record<EventRec["status"], string> = {
  scheduled: "CONFIRMED",
  rescheduled: "CONFIRMED",
  movedOnline: "CONFIRMED",
  postponed: "TENTATIVE",
  cancelled: "CANCELLED",
};

/** `20261212T130000Z`. */
export function icsDate(d: Date): string {
  return d.toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, "");
}

/** Escapes a TEXT value: backslash, semicolon, comma and newlines (RFC 5545 §3.3.11). */
export function icsText(s: string): string {
  return s.replace(/\\/g, "\\\\").replace(/;/g, "\\;").replace(/,/g, "\\,").replace(/\r?\n/g, "\\n");
}

/**
 * Folds a content line at 75 octets, continuation lines starting with a
 * space. Counted in UTF-8 bytes, not characters: a line of accented Dutch or
 * French folded by character count runs over the limit, and strict readers
 * (Outlook) drop the whole event.
 */
export function fold(line: string): string {
  const enc = new TextEncoder();
  const out: string[] = [];
  let cur = "";
  let bytes = 0;
  for (const ch of line) {
    const n = enc.encode(ch).length;
    const limit = out.length === 0 ? 75 : 74;
    if (bytes + n > limit) {
      out.push(cur);
      cur = "";
      bytes = 0;
    }
    cur += ch;
    bytes += n;
  }
  out.push(cur);
  return out.join("\r\n ");
}

/** Which events go in the feed: published or closed ones with a start. Drafts never. */
export function inFeed(ev: EventRec): boolean {
  return ev.publication !== "draft" && !!ev.start;
}

export function buildIcs(events: EventRec[], opts: { name: string; now: Date }): string {
  const lines = ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//Maps of Making//solid-events//EN", "CALSCALE:GREGORIAN", `X-WR-CALNAME:${icsText(opts.name)}`];
  for (const ev of events.filter(inFeed).sort((a, b) => a.start!.getTime() - b.start!.getTime())) {
    const end = ev.end && ev.end > ev.start! ? ev.end : new Date(ev.start!.getTime() + 2 * 3600_000);
    const where = [ev.placeName, ev.placeAddress].filter(Boolean).join(", ");
    lines.push(
      "BEGIN:VEVENT",
      // The event's document IRI never changes (ids are not renamed), so calendar apps update rather than duplicate.
      `UID:${docOf(ev.id)}`,
      `DTSTAMP:${icsDate(ev.modified ?? opts.now)}`,
      `DTSTART:${icsDate(ev.start!)}`,
      `DTEND:${icsDate(end)}`,
      `SUMMARY:${icsText(ev.title || "Event")}`,
      `STATUS:${STATUS[ev.status]}`,
    );
    if (ev.description) lines.push(`DESCRIPTION:${icsText(ev.description)}`);
    if (where) lines.push(`LOCATION:${icsText(where)}`);
    if (ev.registrationUrl) lines.push(`URL:${ev.registrationUrl}`);
    if (ev.keywords.length) lines.push(`CATEGORIES:${ev.keywords.map(icsText).join(",")}`);
    lines.push("END:VEVENT");
  }
  lines.push("END:VCALENDAR");
  return lines.map(fold).join("\r\n") + "\r\n";
}
