/** Which rule gives the deadline of a letter, by who it is addressed to. */
import type { Addressee, Category, Count, Db, EventKind, Organ } from "./types";

/** The organ a letter goes to: an appeal without an addressee goes to the Supervisory Board. */
export function organOf(kind: EventKind, addressee?: Addressee): Addressee | undefined {
  return addressee ?? (kind === "appeal" ? "council" : undefined);
}

/**
 * How long the addressee has to answer, from the saved rules. The category rules are about letters to the
 * administration and the Board; the Supervisory Board and the General Meeting have their own times, and an outside
 * body none of them. Undefined: no rule – the user sets the deadline, Cerber does not guess one.
 */
export function replyRule(db: Pick<Db, "deadlineRules" | "organRules">, category: Category, kind: EventKind, addressee?: Addressee): (Count & { source: string }) | undefined {
  const to = organOf(kind, addressee);
  if (to === "external") return undefined;
  const organ = db.organRules.find((r) => r.organ === (to as Organ))?.reply;
  if (organ || to === "council" || to === "assembly") return organ;
  const r = db.deadlineRules.find((x) => x.category === category);
  return r && { days: r.days, source: r.source };
}
