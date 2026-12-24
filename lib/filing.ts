/** Who a letter goes to: which rule gives its deadline, how far up the cooperative a case has got, who should sign it. */
import { OUTGOING_KINDS, type Addressee, type Case, type CaseEvent, type Category, type Count, type Db, type EventKind, type FilingRule, type Organ } from "./types";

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

export const filingRule = (db: Pick<Db, "filingRules">, category: Category): FilingRule | undefined => db.filingRules.find((r) => r.category === category);

/** The ladder inside the cooperative, from the bottom. */
export type Rung = Exclude<Addressee, "external">;
export const RUNGS: Rung[] = ["admin", "board", "council", "assembly"];

/** The last letter from the cooperative. */
export const lastReply = (c: Case): CaseEvent | undefined => c.events.findLast((e) => e.kind === "response" && !e.authority);

const mine = (c: Case) => c.events.filter((e) => OUTGOING_KINDS.includes(e.kind) && !e.authority);

/** How far up the case has got (index in RUNGS), -1 before the first letter. */
export function reachedRung(c: Case): number {
  const signer = lastReply(c)?.analysis?.formal?.signer;
  // A reply signed by the Board means the Board has dealt with it, whoever the letter was addressed to.
  return Math.max(-1, ...mine(c).map((e) => RUNGS.indexOf((organOf(e.kind, e.addressee) ?? "admin") as Rung)), signer === "board" ? 1 : signer === "council" ? 2 : -1);
}

/**
 * Who to write to next, the same answer for the ladder and for the suggested letters. The Supervisory Board comes
 * after the Board has had its say: a letter signed by the administration is not the Board's position, unless the
 * Board was asked twice and still did not speak. The General Meeting comes only after the Supervisory Board.
 */
export function nextRung(c: Case): Exclude<Rung, "admin"> | undefined {
  const at = reachedRung(c);
  const reply = lastReply(c);
  const signer = reply?.analysis?.formal?.signer;
  if (signer === "council") return "assembly";
  if (at >= 2) return undefined;
  if (at < 1) return "board";
  const asked = mine(c).filter((e) => e.addressee === "board");
  const spoke = reply && (signer === "admin" || signer === "other") && c.events.indexOf(reply) > c.events.indexOf(asked.at(-1)!);
  if (spoke && asked.length < 2) return "board";
  return "council";
}

const MEMBER_ONLY = /(?:składa|złożyć|uprawniony jest|powinien złożyć|może tylko|tylko|wyłącznie)\s+(?:tylko\s+|wyłącznie\s+)?członek|wniosek(?:u)? członka/i;

/** Why this case needs a member's signature: a saved rule, or what the analysis of the last reply found. */
export function memberNeeded(db: Pick<Db, "filingRules">, c: Case): string | undefined {
  const rule = filingRule(db, c.category);
  if (rule?.memberOnly) return rule.source;
  const a = lastReply(c)?.analysis;
  if (!a) return undefined;
  const issue = a.issues?.find((i) => MEMBER_ONLY.test(i.text));
  if (issue) return issue.source ?? "analiza ostatniej odpowiedzi";
  return [a.summary, a.nextStep, ...(a.points ?? []).map((p) => p.note)].some((t) => t && MEMBER_ONLY.test(t)) ? "analiza ostatniej odpowiedzi" : undefined;
}

/** Who should sign the next letter: a member where only a member may, else whoever wrote last. */
export function bestSender(db: Pick<Db, "filingRules" | "people">, c: Case): string | undefined {
  const last = mine(c).findLast((e) => e.senderId)?.senderId;
  if (!memberNeeded(db, c)) return last;
  const p = db.people.find((x) => x.id === last);
  if (p?.role === "member") return p.id;
  return db.people.find((x) => x.id === p?.proxyFor && x.role === "member")?.id ?? db.people.find((x) => x.role === "member")?.id ?? last;
}
