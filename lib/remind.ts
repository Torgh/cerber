/** What a reminder outside the app says: the cases that need something today. */
import { plural } from "./dates";
import { nextStep } from "./nextStep";
import { ACTION_FLAGS, caseRank, caseStatus } from "./status";
import type { Db } from "./types";

export function reminder(db: Db, today: string): { title: string; lines: string[] } | null {
  const rows = db.cases
    .filter((c) => !c.demo)
    .map((c) => ({ c, s: caseStatus(c, today) }))
    .filter(({ s }) => s.flags.some((f) => f === "my-soon" || ACTION_FLAGS.includes(f)))
    .sort((a, b) => caseRank(a.c, a.s) - caseRank(b.c, b.s));
  if (!rows.length) return null;
  return {
    title: `Cerber: ${rows.length} ${plural(rows.length, "sprawa czeka", "sprawy czekają", "spraw czeka")} na działanie`,
    lines: rows.map(({ c, s }) => `#${c.id} ${c.title}: ${nextStep(c, s, db.deadlineRules.find((r) => r.category === c.category))?.title ?? "zobacz sprawę"}`),
  };
}
