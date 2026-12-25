/** Splitting the cooperative's statute and rules into paragraphs, and searching them. */
import type { RulesDoc, RulesSection } from "./types";

const HEAD = /^[ \t]*(§[ \t]*\d+[a-z]?|Art\.[ \t]*\d+[a-z¹²³⁴⁵⁶⁷⁸⁹⁰]*(?:\[\w+\])?)[ \t.]*/gim;

const SUP = "⁰¹²³⁴⁵⁶⁷⁸⁹";
const SUP_LETTERS: Record<string, string> = { a: "ᵃ", b: "ᵇ", c: "ᶜ", d: "ᵈ", e: "ᵉ", f: "ᶠ", g: "ᵍ", h: "ʰ", i: "ⁱ", j: "ʲ", k: "ᵏ", l: "ˡ", m: "ᵐ" };
export const SUP_CLASS = `${SUP}${Object.values(SUP_LETTERS).join("")}`;

/** "8[1]" (how the text layer of the Dziennik Ustaw writes it) → "8¹". */
export function superscripts(s: string): string {
  return s.replace(/(?<=[\da-z])\[(\d{1,3}[a-m]?)\]/g, (_, x: string) => [...x].map((ch) => SUP_LETTERS[ch] ?? SUP[+ch]).join(""));
}

const plain = (s: string) => [...s].map((ch) => (SUP.includes(ch) ? SUP.indexOf(ch) : (Object.entries(SUP_LETTERS).find(([, v]) => v === ch)?.[0] ?? ch))).join("");

/** One form of a paragraph's number however it is written: "Art. 8¹", "art. 8[1]", "art. 8^1" → "art8^1"; "§ 31" → "§31". */
export function canonRef(s: string): string {
  return superscripts(s.toLowerCase().replace(/\^(\d+[a-m]?)/g, "[$1]"))
    .replace(new RegExp(`[${SUP_CLASS}]+`, "g"), (x) => `^${plain(x)}`)
    .replace(/[\s.]/g, "");
}

/** "§ 12" → "§ 12"; "§12." → "§ 12"; "Art.8¹" → "Art. 8¹". */
function cleanRef(raw: string): string {
  const s = superscripts(raw.trim().replace(/\.$/, ""));
  if (s.startsWith("§")) return `§ ${s.slice(1).trim()}`;
  return s.replace(/^Art\.\s*/i, "Art. ");
}

export function splitSections(text: string): RulesSection[] {
  const t = text.replace(/\r\n?/g, "\n").replace(/[ \t]+\n/g, "\n").trim();
  if (!t) return [];
  if ([...t.matchAll(LAW_HEAD)].length >= 5) return splitLaw(t);
  const heads = [...t.matchAll(HEAD)];
  if (heads.length < 2) return chunk(t);
  const out: RulesSection[] = [];
  const pre = t.slice(0, heads[0].index).trim();
  if (pre) out.push({ ref: "Wstęp", text: pre });
  heads.forEach((m, i) => {
    const end = i + 1 < heads.length ? heads[i + 1].index : t.length;
    const body = t.slice(m.index + m[0].length, end).trim();
    out.push({ ref: cleanRef(m[1]), text: body });
  });
  return out;
}

/** An article of an act: "Art. 62a. 1. …". The full stop after the number tells it from "Art. 5 ust. 2" at the start of a line. */
const LAW_HEAD = /^[ \t]*Art\. ?(\d+[a-z]*(?:\[\w+\]|[¹²³⁴⁵⁶⁷⁸⁹⁰]+)?)\. ?/gm;

/**
 * The text of an act from the Dziennik Ustaw: the announcement before it, page headers and headings of chapters are
 * left out, and an article quoted inside another one (its number goes back) stays in that article.
 */
export function splitLaw(text: string): RulesSection[] {
  let t = text.replace(/\r\n?/g, "\n");
  const annex = /Załącznik\s+do\s+obwieszczenia/.exec(t);
  if (annex) t = t.slice(annex.index);
  t = t
    .replace(/^[ \t]*Dziennik Ustaw[ \t]+–[ \t]+\d+[ \t]+–[ \t]+Poz\.[ \t]+\d+[ \t]*\n?/gm, "")
    .replace(/^[ \t]*(\d{4}-\d{2}-\d{2}|©.*)[ \t]*\n/gm, "")
    .replace(/([a-ząćęłńóśźż])-\n([a-ząćęłńóśźż])/g, "$1$2");
  const heads: { ref: string; start: number; body: number }[] = [];
  let last = "";
  for (const m of t.matchAll(LAW_HEAD)) {
    const ref = `Art. ${superscripts(m[1])}`;
    const key = canonRef(ref);
    if (last && key.localeCompare(last, "pl", { numeric: true }) <= 0) continue;
    last = key;
    heads.push({ ref, start: m.index, body: m.index + m[0].length });
  }
  return heads.map((h, i) => ({
    ref: h.ref,
    text: superscripts(t.slice(h.body, heads[i + 1]?.start ?? t.length))
      .replace(/\n\s*(?:Rozdział|Oddział|DZIAŁ|TYTUŁ|KSIĘGA|CZĘŚĆ)\s+[\dIVXLC]+[^\n]*(?:\n[^\n]*){0,6}\s*$/, "")
      .replace(/\n{2,}/g, "\n")
      .trim()
      .replace(/^\d+\)\s+(?=1\.\s)/, ""), // the mark of a footnote
  }));
}

/** A text without paragraphs: pieces of about 1500 characters, cut at blank lines. */
function chunk(t: string): RulesSection[] {
  const parts = t.split(/\n\s*\n/);
  const out: RulesSection[] = [];
  let cur = "";
  for (const p of parts) {
    if (cur && cur.length + p.length > 1500) {
      out.push({ ref: `fragment ${out.length + 1}`, text: cur.trim() });
      cur = "";
    }
    cur += (cur ? "\n\n" : "") + p;
  }
  if (cur.trim()) out.push({ ref: `fragment ${out.length + 1}`, text: cur.trim() });
  return out;
}

export function fold(s: string): string {
  return s
    .toLowerCase()
    .replace(/ł/g, "l")
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "");
}

/** Polish words change their endings; matching on the start of each word finds "terminu" for "termin". */
function stem(w: string): string {
  return w.length > 6 ? w.slice(0, Math.max(5, w.length - 3)) : w.length > 4 ? w.slice(0, -1) : w;
}

export interface RulesHit {
  docId: string;
  docTitle: string;
  ref: string;
  text: string;
  score: number;
  /** 0–1: how much of the query, by weight, the paragraph contains. A word found nowhere counts against every one. */
  coverage: number;
  /** Words of the query found here and in few other paragraphs. */
  telling: number;
  /** How many words of the query say what it is about. */
  subject: number;
}

/** Words that ask, link or address, and say nothing about the subject. */
const EMPTY_WORDS = new Set("kto kogo komu czym jak jaki jaka jakie jakim ile kiedy gdzie czy dla oraz jest byl byla bylo byly nie tak ale ktory ktora ktore ktorych tego tej tym ten sie przez przy pod nad lub albo moj moja moje mojej mojego prosze sprawa sprawy sprawie podac podanie wyjasnic wyjasnienie informacja informacje dlaczego".split(" "));

export function searchRules(docs: RulesDoc[], query: string, limit = 8, includeOld = false): RulesHit[] {
  const terms = [...new Set(fold(query).split(/[^a-z0-9§]+/).filter((w) => w.length >= 3).map(stem))];
  const empty = new Set([...EMPTY_WORDS].map(stem));
  const refs = new Set([...query.matchAll(new RegExp(`(?:§|art\\.?)\\s*\\d+[a-z]{0,2}(?![a-z])(?:[${SUP_CLASS}]+|\\[\\w+\\]|\\^\\w+)?`, "gi"))].map((m) => canonRef(m[0])));
  const hits: RulesHit[] = [];
  const all = docs.filter((d) => !d.supersededBy || includeOld).flatMap((doc) => doc.sections.map((s) => ({ doc, s, hay: ` ${fold(s.text).replace(/[^a-z0-9§]+/g, " ")}` })));
  // A word found in every paragraph says little; one found in a few says which paragraph it is.
  const df = terms.map((term) => all.filter((x) => x.hay.includes(` ${term}`)).length);
  const weight = df.map((n) => Math.log((all.length + 1) / (n + 0.5)));
  const subject = terms.map((term) => !empty.has(term));
  const total = weight.reduce((s, w, i) => s + (subject[i] ? Math.max(0, w) : 0), 0);
  const subjects = subject.filter(Boolean).length;
  const rare = Math.max(1, all.length * 0.12);
  for (const { doc, s, hay } of all) {
    let score = 0;
    let covered = 0;
    let telling = 0;
    terms.forEach((term, i) => {
      const n = hay.split(` ${term}`).length - 1;
      if (!n) return;
      score += weight[i] * (1 + Math.min(n, 5) * 0.2);
      if (!subject[i]) return;
      covered += Math.max(0, weight[i]);
      if (df[i] <= rare) telling++;
    });
    score /= Math.sqrt(1 + hay.length / 6000); // long paragraphs mention everything
    if (refs.has(canonRef(s.ref))) score += 10;
    if (score > 0) hits.push({ docId: doc.id, docTitle: doc.title, ref: s.ref, text: s.text, score, coverage: total ? covered / total : 0, telling, subject: subjects });
  }
  return hits.sort((a, b) => b.score - a.score).slice(0, limit);
}
