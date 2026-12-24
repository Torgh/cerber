/** Open deadlines as an iCalendar file (RFC 5545), so that a phone or Outlook reminds of them when Cerber is closed. */
import { addDays, plDays } from "./dates";
import { deadlineState } from "./status";
import type { Db } from "./types";

const esc = (s: string) => s.replace(/\\/g, "\\\\").replace(/;/g, "\\;").replace(/,/g, "\\,").replace(/\r?\n/g, "\\n");

/** Lines longer than 75 bytes go on in the next line, after a space. */
function fold(line: string): string {
  const out: string[] = [];
  let cur = "";
  let size = 0;
  for (const ch of line) {
    const n = new TextEncoder().encode(ch).length;
    if (size + n > (out.length ? 74 : 75)) {
      out.push(cur);
      cur = "";
      size = 0;
    }
    cur += ch;
    size += n;
  }
  return [...out, cur].join("\r\n ");
}

const day = (s: string) => s.replace(/-/g, "");

export function calendar(db: Db, today: string, now: string): string {
  const stamp = now.replace(/[-:]/g, "").replace(/\.\d+/, "");
  const lines = ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//Cerber//PL", "CALSCALE:GREGORIAN", "METHOD:PUBLISH", "X-WR-CALNAME:Cerber"];
  for (const c of db.cases) {
    if (c.stage === "closed") continue;
    for (const d of c.deadlines) {
      const s = deadlineState(d, today, c);
      if (s.state === "done" || s.state === "dropped" || s.chased) continue;
      const mine = d.party === "me";
      const summary = `${mine ? "Mój termin" : (d.authority ?? "Spółdzielnia")}: ${d.label} (#${c.id})`;
      lines.push(
        "BEGIN:VEVENT",
        `UID:${d.id}@cerber`,
        `DTSTAMP:${stamp}`,
        `DTSTART;VALUE=DATE:${day(d.due)}`,
        `DTEND;VALUE=DATE:${day(addDays(d.due, 1))}`,
        `SUMMARY:${esc(summary)}`,
        `DESCRIPTION:${esc([c.title, d.source, s.state === "late" ? `Po terminie od ${plDays(-s.left)}` : undefined].filter(Boolean).join("\n"))}`,
        "TRANSP:TRANSPARENT",
      );
      // At 9:00: my deadline also three days ahead; theirs on the day after, when a reminder can go out.
      for (const trigger of mine ? ["-P2DT15H", "PT9H"] : ["P1DT9H"]) lines.push("BEGIN:VALARM", "ACTION:DISPLAY", `DESCRIPTION:${esc(summary)}`, `TRIGGER:${trigger}`, "END:VALARM");
      lines.push("END:VEVENT");
    }
  }
  lines.push("END:VCALENDAR");
  return lines.map(fold).join("\r\n") + "\r\n";
}
