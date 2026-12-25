/**
 * Cases saved before Cerber kept the topic, the addressee or the decision: what is missing and what it probably is.
 * These are proposals – nothing is saved until the user approves it (ops.completeCase).
 */
import { lastReply } from "./filing";
import { fold } from "./rules";
import { guessTopic, guessUrgent, topicByKey } from "./topics";
import { OUTGOING_KINDS, type Addressee, type AnalysisPoint, type Case, type CaseEvent, type Decision, type Gap, type Signer } from "./types";

export interface Missing {
  /** The proposed topic, when the case has none. */
  topic?: string;
  /** Nobody said yet whether it is urgent, and the words or the topic point to a danger. */
  urgent?: boolean;
  letters: { event: CaseEvent; guess?: Addressee }[];
  /** The last reply: who signed it, what it decides, and why its points are open. */
  reply?: { event: CaseEvent; signer?: { guess?: Signer }; decision?: { guess?: Decision }; points: { index: number; point: string; note?: string; guess?: Gap }[] };
  count: number;
}

/** The gaps by name: "temat", "adresat pisma „Zgłoszenie”". */
export function missingNames(m: Missing): string[] {
  const n = m.reply?.points.length ?? 0;
  return [
    ...(m.topic ? ["temat"] : []),
    ...(m.urgent ? ["czy sprawa jest pilna"] : []),
    ...(m.letters.length === 1 ? [`adresat pisma „${m.letters[0].event.title}”`] : m.letters.length ? [`adresaci pism: ${m.letters.length}`] : []),
    ...(m.reply?.signer ? ["kto podpisał odpowiedź"] : []),
    ...(m.reply?.decision ? ["co rozstrzyga odpowiedź"] : []),
    ...(n ? [`powód przy niezałatwionych punktach: ${n}`] : []),
  ];
}

function guessAddressee(e: CaseEvent): Addressee | undefined {
  const t = fold(`${e.title} ${e.description ?? ""}`);
  if (/rad\w* nadzorcz/.test(t)) return "council";
  if (/walne\w* zgromadz/.test(t)) return "assembly";
  if (/do zarzadu/.test(t)) return "board";
  if (/do (?:administracji|adm\b)/.test(t)) return "admin";
  return undefined;
}

function guessGap(p: AnalysisPoint): Gap | undefined {
  const n = fold(p.note ?? "");
  if (/odmaw|odmow|nie jest potrzebn|nie uwzgledn|nie zgadza/.test(n)) return "refused";
  if (/bez dat|brak dat|bez termin|ogolnik|nie wiadomo|nie wykona|nadal/.test(n)) return "undone";
  return n || p.answered === "partly" ? undefined : "skipped";
}

function guessDecision(e: CaseEvent): Decision | undefined {
  const a = e.analysis!;
  if (/\bodmaw|\bodmow|odmowa|nie wydaje/.test(fold(`${e.title} ${a.summary}`))) return "refused";
  const points = a.points ?? [];
  if (!points.length) return undefined;
  if (points.every((p) => p.answered === "no") && points.some((p) => guessGap(p) === "refused")) return "refused";
  if (points.every((p) => p.answered === "yes")) return "granted";
  return points.some((p) => p.answered !== "no") ? "partly" : "none";
}

function guessSigner(e: CaseEvent): Signer | undefined {
  const t = fold(`${e.title} ${e.analysis?.summary ?? ""} ${e.description ?? ""}`);
  const m = /podpisa\w* (?:przez )?(zarzad|prezes|administracj|kierowni|rad\w* nadzorcz)/.exec(t);
  return !m ? undefined : /^(zarzad|prezes)/.test(m[1]) ? "board" : m[1].startsWith("rad") ? "council" : "admin";
}

export function missingData(c: Case): Missing {
  const letters = c.events.filter((e) => OUTGOING_KINDS.includes(e.kind) && e.kind !== "appeal" && !e.addressee && !e.authority).map((event) => ({ event, guess: guessAddressee(event) }));
  const e = lastReply(c);
  const a = e?.analysis;
  let reply: Missing["reply"];
  if (e && a) {
    const points = (a.points ?? []).flatMap((p, index) => (p.answered === "yes" || p.gap || p.reply ? [] : [{ index, point: p.point, note: p.note, guess: guessGap(p) }]));
    const r = { event: e, ...(a.formal?.signer ? {} : { signer: { guess: guessSigner(e) } }), ...(a.decision ? {} : { decision: { guess: guessDecision(e) } }), points };
    if (r.signer || r.decision || points.length) reply = r;
  }
  const topic = c.topic ? undefined : guessTopic(c.title, c.description).key;
  const urgent = (c.urgent === undefined && c.stage !== "closed" && guessUrgent(topicByKey(c.topic ?? topic)!, c.title, c.description)) || undefined;
  return { topic, urgent, letters, reply, count: (topic ? 1 : 0) + (urgent ? 1 : 0) + letters.length + (reply ? (reply.signer ? 1 : 0) + (reply.decision ? 1 : 0) + reply.points.length : 0) };
}
