/**
 * The inbox: e-mails, scans and photos that are not in any case yet. Cerber reads what it can and proposes the case and
 * the dates; nothing goes on a timeline before the user approves it.
 */
import { isValidDate } from "./dates";
import { fold } from "./rules";
import { OUTGOING_KINDS, type Case, type Db, type EventKind, type InboxItem } from "./types";

export interface InboxMatch {
  caseId: number;
  score: number;
  /** Why this case: shown beside the proposal. */
  why: string;
}

/** One form of a reference number: "TE / 0412/2026" and "te/0412/2026" are the same. */
const plainRef = (s: string) => fold(s).replace(/[^a-z0-9/-]+/g, "");
const plainText = (s: string) => ` ${fold(s).replace(/[^a-z0-9]+/g, " ").trim()} `;
/** "Odp.: RE: Winda" → "winda" */
const bareSubject = (s: string) => plainText(s.replace(/^(?:\s*(?:re|odp|fw|fwd|pd)\s*\.?\s*:)+/i, "")).trim();

const MONTHS = ["stycznia", "lutego", "marca", "kwietnia", "maja", "czerwca", "lipca", "sierpnia", "wrzesnia", "pazdziernika", "listopada", "grudnia"];

/** The date a letter bears: the first one near its top. */
export function letterDateIn(text: string): string | undefined {
  const top = fold(text.slice(0, 900));
  const m = /\b(\d{1,2})[. ]\s?(?:(\d{1,2})[. ]\s?|([a-z]{4,12}) )(20\d{2})\b/.exec(top);
  if (!m) return undefined;
  const month = m[2] ? Number(m[2]) : MONTHS.indexOf(m[3]) + 1;
  const iso = `${m[4]}-${String(month).padStart(2, "0")}-${m[1].padStart(2, "0")}`;
  return isValidDate(iso) ? iso : undefined;
}

/** The reference number of a letter, only when it is labelled as one ("L.dz.", "Znak sprawy:", "Sygn."). */
export function referenceIn(text: string): string | undefined {
  const m = /(?:\bl\. ?dz\.|\bznak(?: sprawy| pisma)?:|\bnasz znak:?|\bsygn(?:atura|\.)):? {0,3}([\p{L}\d][\p{L}\d./-]{2,40})/iu.exec(text.slice(0, 3000));
  const ref = m?.[1].replace(/[./-]+$/, "");
  return ref && /\d/.test(ref) ? ref : undefined;
}

const words = (s: string) => [...new Set(plainText(s).trim().split(" ").filter((w) => w.length >= 5).map((w) => w.slice(0, Math.max(5, w.length - 3))))];

/** Cases this item may belong to, the most likely first. A number both sides use decides; words only suggest. */
export function inboxMatches(db: Pick<Db, "cases">, item: InboxItem): InboxMatch[] {
  const all = [item.subject, item.reference, item.note, item.text].filter(Boolean).join("\n");
  const refs = plainRef(all);
  const text = plainText(all);
  const subject = item.subject ? bareSubject(item.subject) : "";
  const rate = (c: Case): InboxMatch | undefined => {
    const named = c.events.find((e) => e.reference && plainRef(e.reference).length >= 5 && /\d/.test(e.reference) && refs.includes(plainRef(e.reference)));
    const closed = c.stage === "closed" ? 2 : 0;
    if (named) return { caseId: c.id, score: 10 - closed, why: `sygnatura ${named.reference}` };
    const titles = [c.title, ...c.events.map((e) => e.title), ...c.drafts.map((d) => d.title)].map((t) => plainText(t).trim());
    if (subject.length >= 8 && titles.some((t) => t === subject || (t.length >= 12 && subject.includes(t)) || (subject.length >= 12 && t.includes(subject)))) return { caseId: c.id, score: 7 - closed, why: "ten sam temat wiadomości" };
    const own = words(c.title);
    const found = own.filter((w) => text.includes(` ${w}`));
    if (own.length && found.length >= Math.max(own.length > 1 ? 2 : 1, own.length / 2)) return { caseId: c.id, score: 2 + found.length / own.length - closed, why: "podobne słowa" };
    return undefined;
  };
  return db.cases.flatMap((c) => rate(c) ?? []).filter((m) => m.score > 0).sort((a, b) => b.score - a.score || b.caseId - a.caseId);
}

const domain = (email?: string) => email?.split("@")[1]?.trim().toLowerCase();

/** What the item would be on the timeline. Every value is shown to the user to correct. */
export function inboxEvent(db: Pick<Db, "cases" | "coop">, item: InboxItem, today: string): { kind: EventKind; date: string; letterDate?: string; reference?: string; title?: string; method?: "email" } {
  const coop = [db.coop?.email, db.coop?.adminEmail].map(domain).filter(Boolean);
  const mine = item.kind === "mail" && !coop.includes(domain(item.fromEmail)) && !!item.toEmails?.some((x) => coop.includes(domain(x)));
  const known = item.reference && db.cases.some((c) => c.events.some((e) => OUTGOING_KINDS.includes(e.kind) && e.reference && plainRef(e.reference) === plainRef(item.reference!)));
  const date = item.date ?? today;
  return {
    kind: mine ? "letter" : "response",
    date,
    letterDate: !mine && item.letterDate && item.letterDate < date ? item.letterDate : undefined,
    reference: known ? undefined : item.reference,
    title: item.subject?.replace(/^(?:\s*(?:re|odp|fw|fwd|pd)\s*\.?\s*:)+\s*/i, "") || undefined,
    method: item.kind === "mail" ? "email" : undefined,
  };
}

/** A short name for the list. */
export const inboxTitle = (item: InboxItem) => item.subject || item.note?.split("\n")[0].slice(0, 80) || item.files[0]?.name || "Bez tytułu";
