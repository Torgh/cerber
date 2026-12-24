/** The ladder inside the cooperative: how far the case has got, what comes next and until when. */
import { daysBetween, formatDate, plCount, plDays } from "./dates";
import { organOf } from "./filing";
import { appealDue, lastReply, type LetterVariant } from "./letters";
import { topicByKey } from "./topics";
import { ADDRESSEE_LABEL, OUTGOING_KINDS, type Addressee, type Case, type Db } from "./types";

export type Rung = Exclude<Addressee, "external">;
const RUNGS: Rung[] = ["admin", "board", "council", "assembly"];

export interface LadderStep {
  rung: Rung;
  label: string;
  state: "done" | "now" | "next" | "later";
  text?: string;
  variant?: LetterVariant;
}

export interface Ladder {
  steps: LadderStep[];
  /** An outside body, for the kind of problem of this case. */
  outside?: { name: string; when: string };
}

export function ladder(db: Pick<Db, "organRules">, c: Case, today: string): Ladder {
  const mine = c.events.filter((e) => OUTGOING_KINDS.includes(e.kind) && !e.authority);
  const reached = Math.max(-1, ...mine.map((e) => RUNGS.indexOf((organOf(e.kind, e.addressee) ?? "admin") as Rung)));
  const reply = lastReply(c);
  const signer = reply?.analysis?.formal?.signer;
  // A reply signed by the Board means the Board has dealt with it, whoever the letter was addressed to.
  const at = Math.max(reached, signer === "board" ? 1 : signer === "council" ? 2 : -1);
  const steps = RUNGS.map((rung, i): LadderStep => {
    const state = i < at ? "done" : i === at ? "now" : i === at + 1 ? "next" : "later";
    const step: LadderStep = { rung, label: ADDRESSEE_LABEL[rung], state };
    const rule = db.organRules.find((r) => r.organ === rung)?.reply;
    if (state !== "done" && rule) step.text = `na odpowiedź: ${plCount(rule)} (${rule.source})`;
    if (state === "now" && rung === "admin" && mine.length && !mine.some((e) => e.addressee)) step.text = "przyjęte, bo pisma nie mają adresata (uzupełnisz go w edycji pisma)";
    if (state === "next" && at >= 0 && rung !== "admin" && (rung !== "assembly" || signer === "council")) {
      step.variant = rung;
      const from = rung === "council" ? "board" : rung === "assembly" ? "council" : undefined;
      const decision = reply?.analysis?.decision;
      if (from && reply && signer === from && (decision === "refused" || decision === "partly")) {
        const due = appealDue(db, from, reply.date);
        if (due) {
          const left = daysBetween(today, due);
          step.text = left >= 0 ? `odwołanie do ${formatDate(due)} (zostało ${plDays(left)})` : `termin odwołania minął ${formatDate(due)} – możliwa nadal skarga`;
        } else step.text = "ustaw w Regulaminach, ile dni jest na odwołanie";
      }
    }
    return step;
  });
  const out = topicByKey(c.topic)?.outside;
  return { steps, outside: out && { name: out.name, when: out.when } };
}
