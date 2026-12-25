/** What a reply should be measured against: the demands of my letter it answers. */
import { OUTGOING_KINDS, type Case, type CaseEvent } from "./types";

/** The numbered lines after "Wnoszę o:" in the last letter sent before the reply; nothing when its text is not in Cerber. */
export function askedPoints(c: Case, reply: CaseEvent): string[] {
  const before = c.events.slice(0, c.events.indexOf(reply)).filter((e) => OUTGOING_KINDS.includes(e.kind) && (e.authority ?? "") === (reply.authority ?? ""));
  const letter = before.findLast((e) => c.drafts.some((d) => d.id === e.draftId));
  const body = c.drafts.find((d) => d.id === letter?.draftId)?.body;
  const lines = body?.split("\n") ?? [];
  const at = lines.findIndex((l) => /^\s*(?:wnoszę|proszę|żądam|wnioskuję)(?![a-ząćęłńóśźż]).*:\s*$/i.test(l));
  if (at < 0) return [];
  const out: string[] = [];
  for (const l of lines.slice(at + 1)) {
    const m = /^\s*(?:\d+[.)]|[-•])\s+(.+?)[;.,]?\s*$/.exec(l);
    if (m) out.push(m[1]);
    else if (l.trim() && out.length) break;
  }
  return out;
}
