/** What a reminder outside the app says: the cases that need something today. */
import { plural } from "./dates";
import { inboxTitle } from "./inbox";
import { nextStep } from "./nextStep";
import { scopedDb } from "./scope";
import { ACTION_FLAGS, caseRank, caseStatus } from "./status";
import type { Db } from "./types";

export function reminder(db: Db, today: string): { title: string; lines: string[] } | null {
  const rows = db.cases
    .filter((c) => !c.demo)
    .map((c) => ({ c, s: caseStatus(c, today) }))
    .filter(({ s }) => s.flags.some((f) => f === "my-soon" || ACTION_FLAGS.includes(f)))
    .sort((a, b) => caseRank(a.c, a.s) - caseRank(b.c, b.s));
  const waiting = db.inbox.length;
  if (!rows.length && !waiting) return null;
  const inbox = `${waiting} ${plural(waiting, "rzecz", "rzeczy", "rzeczy")} w skrzynce`;
  const rules = scopedDb(db).deadlineRules;
  return {
    title: rows.length ? `Cerber: ${rows.length} ${plural(rows.length, "sprawa czeka", "sprawy czekają", "spraw czeka")} na działanie${waiting ? `, ${inbox}` : ""}` : `Cerber: ${inbox} do przypisania`,
    lines: [...rows.map(({ c, s }) => `#${c.id} ${c.title}: ${nextStep(c, s, rules.find((r) => r.category === c.category))?.title ?? "zobacz sprawę"}`), ...(waiting ? [`Skrzynka: ${db.inbox.map(inboxTitle).join(", ")}`] : [])],
  };
}
