/** What needs attention in a case: overdue answers, deadlines coming up, missing deadlines, unread replies. */
import { daysBetween } from "./dates";
import { GAP_LABEL, OUTGOING_KINDS, SIGNER_LABEL, type Analysis, type AnalysisPoint, type Case, type CaseEvent, type Deadline, type Draft } from "./types";

/** "Coming up" means within this many days. */
export const SOON_DAYS = 7;

/** A case that got its answer and has had no event and no deadline for this long has stalled. */
export const STALL_DAYS = 14;

/** A case written down and not sent anywhere for this long has been forgotten. */
export const FORGOTTEN_DAYS = 7;

/** A reply that settles less than this share of my points is incomplete (yes = 1, partly = ½). */
export const COMPLETE_SHARE = 0.5;

export type Flag =
  | "overdue"
  | "my-overdue"
  | "no-deadline"
  | "to-analyze"
  | "late-reply"
  | "draft-unsent"
  | "incomplete"
  | "stalled"
  | "my-soon"
  | "soon";

export const FLAG_LABEL: Record<Flag, string> = {
  overdue: "po terminie",
  "my-overdue": "mój termin minął",
  "no-deadline": "bez terminu – ustaw",
  "to-analyze": "odpowiedź do przeczytania",
  "late-reply": "odpowiedź po zamknięciu",
  "draft-unsent": "projekt pisma do wysłania",
  incomplete: "niepełna odpowiedź",
  stalled: "brak następnego kroku",
  "my-soon": "mój termin się zbliża",
  soon: "termin się zbliża",
};

/** Flags that put a case under "Wymaga działania". */
export const ACTION_FLAGS: Flag[] = ["overdue", "my-overdue", "to-analyze", "late-reply", "no-deadline", "draft-unsent", "incomplete", "stalled"];

/** "załatwiony", "odmowa", "pominięty w piśmie"; only "niezałatwiony" when the analysis does not say why. */
export function pointLabel(p: AnalysisPoint): string {
  if (p.answered === "yes") return "załatwiony";
  return p.gap ? GAP_LABEL[p.gap] : p.answered === "partly" ? "załatwiony częściowo" : "niezałatwiony";
}

/** How much of my letter the reply settles, from its analysis. Undefined without points. */
export function answeredShare(a?: Analysis): { share: number; answered: number; total: number; missing: string[] } | undefined {
  const points = a?.points;
  if (!points?.length) return undefined;
  const score = points.reduce((s, p) => s + (p.answered === "yes" ? 1 : p.answered === "partly" ? 0.5 : 0), 0);
  return {
    share: score / points.length,
    answered: points.filter((p) => p.answered === "yes").length,
    total: points.length,
    missing: points.filter((p) => p.answered === "no").map((p) => p.point),
  };
}

/** How often a promise was moved, and how often only after its date had passed (broken). */
export function promiseMoves(d: Deadline): { moved: number; broken: number; dates: string[] } {
  const h = d.history ?? [];
  return { moved: h.length, broken: h.filter((m) => m.movedOn > m.due).length, dates: [...h.map((m) => m.due), d.due] };
}

/** Formal shortcomings of a reply, from its analysis: signed outside the organs, no appeal instruction, no reasons. */
export function formalIssues(a?: Analysis): string[] {
  const f = a?.formal;
  if (!f) return [];
  const out: string[] = [];
  if (f.signer === "admin" || f.signer === "other") out.push(`podpisane przez: ${f.signedBy ?? SIGNER_LABEL[f.signer]} – nie organ spółdzielni`);
  if (f.appealInstruction === false) out.push("brak pouczenia o odwołaniu");
  if (f.justification === false) out.push("brak uzasadnienia");
  return out;
}

export function isIncomplete(a?: Analysis): boolean {
  const s = answeredShare(a);
  return !!s && s.share < COMPLETE_SHARE;
}

export interface DeadlineState {
  deadline: Deadline;
  /** Days left (negative: days late). */
  left: number;
  state: "done" | "dropped" | "late" | "soon" | "open";
  /** Met only formally: the reply that met it leaves most of my letter unanswered. */
  incomplete?: boolean;
  /** Late, but I have already sent a reminder or an appeal about it: that letter's deadline counts now. */
  chased?: boolean;
  /** Received after the deadline, but the letter itself is dated within it. */
  datedInTime?: string;
}

/** Pass the case to find out whether the reply that met a deadline was incomplete or dated in time. */
export function deadlineState(d: Deadline, today: string, c?: Case): DeadlineState {
  const left = daysBetween(today, d.due);
  if (d.dropped) return { deadline: d, left, state: "dropped" };
  if (d.doneAt) {
    const by = d.doneEventId ? c?.events.find((e) => e.id === d.doneEventId) : undefined;
    const s: DeadlineState = { deadline: d, left: daysBetween(d.doneAt, d.due), state: "done" };
    if (d.type === "reply" && isIncomplete(by?.analysis)) s.incomplete = true;
    if (s.left < 0 && by?.letterDate && by.letterDate <= d.due) s.datedInTime = by.letterDate;
    return s;
  }
  if (left < 0) return { deadline: d, left, state: "late", ...(c && isChased(c, d) ? { chased: true } : {}) };
  if (left <= SOON_DAYS) return { deadline: d, left, state: "soon" };
  return { deadline: d, left, state: "open" };
}

function isChased(c: Case, d: Deadline): boolean {
  if (d.party !== "coop") return false;
  const i = c.events.findLastIndex((e) => (e.kind === "reminder" || e.kind === "appeal") && e.date > d.due && e.id !== d.fromEventId && (e.authority ?? "") === (d.authority ?? ""));
  // A broken promise: the reminder settles nothing once it has been answered and the promise is still open.
  return i >= 0 && (d.type === "reply" || !c.events.slice(i + 1).some((e) => e.kind === "response"));
}

/** My own deadline that a letter settles ("Zapytać o wynik przeglądu"), once it is close or past. */
export function askTask(c: Case, today: string): Deadline | undefined {
  return c.deadlines.find((d) => d.party === "me" && !d.appeal && !d.doneAt && !d.dropped && daysBetween(today, d.due) <= SOON_DAYS && /^\s*(?:zapyta|spyta|napisa|wys[łl]a|poprosi|ponagli|złożyć (?:pismo|wniosek)|pismo|wniosek)/i.test(d.label));
}

/**
 * Letters whose deadline is running and which have no proof of delivery: neither a file added after sending (the
 * stamped copy, the receipt) nor my word that I keep it. The time to answer is counted from the delivery.
 */
export function unproven(c: Case): CaseEvent[] {
  if (c.stage === "closed") return [];
  return c.events.filter((e) => {
    if (!OUTGOING_KINDS.includes(e.kind) || e.proof) return false;
    if (!c.deadlines.some((d) => d.fromEventId === e.id && d.type === "reply" && !d.doneAt && !d.dropped)) return false;
    const draft = c.drafts.find((d) => d.id === e.draftId);
    if (e.draftId && !draft) return false; // a letter written in another case is asked about there
    const enclosed = new Set(draft?.files?.map((f) => f.id));
    return !e.files.some((f) => !enclosed.has(f.id));
  });
}

/** The last reply, when it dodges most of my points and I have neither written back nor let it be. */
export function unansweredReply(c: Case): CaseEvent | undefined {
  const i = c.events.findLastIndex((e) => e.kind === "response");
  const reply = c.events[i];
  if (!reply || reply.accepted || !isIncomplete(reply.analysis)) return undefined;
  return c.events.slice(i + 1).some((e) => OUTGOING_KINDS.includes(e.kind)) ? undefined : reply;
}

export interface CaseStatus {
  flags: Flag[];
  /** The open deadline that matters most: the most overdue, else the nearest. */
  next?: DeadlineState;
  open: DeadlineState[];
  /** Replies with a scan that neither the user nor Claude has assessed yet. */
  toAnalyze: string[];
  /** Drafts not marked as sent. */
  unsent: Draft[];
  /** Days since the last event, when the case has stalled. */
  idleDays?: number;
}

export function caseStatus(c: Case, today: string): CaseStatus {
  const closed = c.stage === "closed";
  const open = closed
    ? []
    : c.deadlines
        .map((d) => deadlineState(d, today, c))
        .filter((s) => s.state === "late" || s.state === "soon" || s.state === "open")
        .sort((a, b) => a.left - b.left);
  const flags: Flag[] = [];
  if (closed && c.events.some((e) => e.id === c.lateReply)) flags.push("late-reply");
  if (open.some((s) => s.state === "late" && s.deadline.party === "coop" && !s.chased)) flags.push("overdue");
  if (open.some((s) => s.state === "late" && s.deadline.party === "me")) flags.push("my-overdue");
  if (
    (c.stage === "waiting" || c.stage === "escalated") &&
    !open.some((s) => s.deadline.party === "coop" && s.deadline.type === "reply" && !s.chased)
  )
    flags.push("no-deadline");
  const toAnalyze = closed ? [] : c.events.filter((e) => e.kind === "response" && e.files.length && !e.analysis).map((e) => e.id);
  if (toAnalyze.length) flags.push("to-analyze");
  const unsent = closed ? [] : c.drafts.filter((d) => !d.sentAt);
  if (unsent.length) flags.push("draft-unsent");

  // Answered: either the reply dodged my points (also when a promise is still running), or the case just sits there.
  let idleDays: number | undefined;
  if (c.stage === "answered" && !unsent.length && !toAnalyze.length) {
    const last = c.events[c.events.length - 1];
    if (unansweredReply(c)) flags.push("incomplete");
    else if (!open.length && last && daysBetween(last.date, today) >= STALL_DAYS) {
      idleDays = daysBetween(last.date, today);
      flags.push("stalled");
    }
  }
  // Written down, and nothing was sent or prepared: nobody but me will move it.
  if (c.stage === "draft" && !unsent.length && !open.length) {
    const idle = daysBetween([c.createdAt.slice(0, 10), ...c.events.map((e) => e.date)].sort().at(-1)!, today);
    if (idle >= FORGOTTEN_DAYS) {
      idleDays = idle;
      flags.push("stalled");
    }
  }
  if (open.some((s) => s.state === "soon" && s.deadline.party === "me")) flags.push("my-soon");
  if (open.some((s) => s.state === "soon" && s.deadline.party === "coop")) flags.push("soon");
  return { flags, next: open.find((s) => !s.chased), open, toAnalyze, unsent, idleDays };
}

/** Order of the case list: what needs action first, closed cases last. */
export function caseRank(c: Case, s: CaseStatus): number {
  const f = s.flags;
  if (c.stage === "closed") return f.includes("late-reply") ? 1 : 9;
  if (c.urgent) return f.some((x) => ACTION_FLAGS.includes(x)) ? -1 : 0;
  if (f.includes("overdue") || f.includes("my-overdue")) return 0;
  if (f.includes("to-analyze") || f.includes("no-deadline")) return 1;
  if (f.includes("draft-unsent") || f.includes("incomplete") || f.includes("stalled")) return 2;
  if (f.includes("my-soon") || f.includes("soon")) return 3;
  if (c.stage === "draft") return 5;
  return 4;
}
