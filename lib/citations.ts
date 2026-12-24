/**
 * Checks the rules a letter cites against the stored documents: does the paragraph exist, does it have that
 * "ust." / "pkt", and what does it say. Cerber compares numbers, not meaning – the text is shown so that the user
 * can judge whether it says what the letter claims.
 */
import { LAWS } from "./laws";
import { canonRef, fold, SUP_CLASS } from "./rules";
import type { RulesDoc } from "./types";

export type CitationStatus =
  | "ok"
  /** The paragraph is there, but not this ust. / pkt / lit. */
  | "no-unit"
  | "no-section"
  /** The act or rules are recognised or named, but not stored. */
  | "no-doc"
  /** The letter does not say which document this is. */
  | "unclear";

export interface Citation {
  raw: string;
  status: CitationStatus;
  docId?: string;
  docTitle?: string;
  /** The cited passage as stored. */
  text?: string;
}

export const CITATION_LABEL: Record<CitationStatus, string> = {
  ok: "jest w bazie",
  "no-unit": "nie ma takiego ustępu / punktu",
  "no-section": "nie ma takiego paragrafu w bazie",
  "no-doc": "dokumentu nie ma w bazie",
  unclear: "nie wiadomo, z jakiego dokumentu",
};

const UNIT = `(?:\\s*,?\\s*(?:§\\s*\\d+[a-z]?|ust\\.\\s*\\d+[a-z]?|pkt\\s*\\d+[a-z]?|lit\\.\\s*[a-z])(?:[${SUP_CLASS}]+|\\[\\w+\\]|\\^\\w+)?(?![a-ząćęłńóśźż]))`;
/** Units of a "§": another "§" after it is another paragraph, not a part of this one. */
const PLAIN_UNIT = UNIT.replace("§\\s*\\d+[a-z]?|", "");
const NUMBER = `\\d+[a-z]{0,2}(?![a-ząćęłńóśźż])(?:[${SUP_CLASS}]+|\\[\\w+\\]|\\^\\w+)?`;
const CITE = new RegExp(`(?:(§)\\s*(${NUMBER})(${PLAIN_UNIT}*)|\\b(art\\.)\\s*(${NUMBER})(${UNIT}*))`, "gi");
/** "art. 26 i 26a ustawy…", "art. 61 pkt 1, 62 ust. 1": the numbers after the first one. */
const MORE = new RegExp(`^\\s*(?:,|i|oraz|lub)\\s+(${NUMBER})(${UNIT}*)(?=\\s*(?:,\\s*\\d|i\\s+\\d|oraz\\s+\\d|ustaw|praw|kodeks|statut|regulamin|k\\.\\s?c|usm|$))`, "i");

interface Hit {
  raw: string;
  ref: string;
  units: string;
  start: number;
  end: number;
}

function hits(text: string): Hit[] {
  const out: Hit[] = [];
  for (const m of text.matchAll(CITE)) {
    const sign = m[1] ? "§" : "art.";
    const [number, units] = m[1] ? [m[2], m[3]] : [m[5], m[6]];
    let end = m.index + m[0].length;
    out.push({ raw: m[0].trim(), ref: `${sign} ${number}`, units, start: m.index, end });
    for (let more = MORE.exec(text.slice(end)); more; more = MORE.exec(text.slice(end))) {
      const start = end + more[0].indexOf(more[1]);
      end += more[0].length;
      out.push({ raw: `${sign} ${more[1]}${more[2]}`.trim(), ref: `${sign} ${more[1]}`, units: more[2], start, end });
    }
  }
  return out;
}

type Doc = { doc?: RulesDoc; title: string };

/** Words that tell one set of rules from another: "Regulamin udostępniania dokumentów członkom" → udostep, dokume, czlonk. */
const words = (s: string) => [...new Set((fold(s).match(/[a-z]{4,}/g) ?? []).filter((w) => !/^(regulamin|statut|spoldzieln|mieszkaniow|aneks|rady|rada)/.test(w)).map((w) => w.slice(0, 6)))];

/** The document named in a piece of text, with the position of its name. */
function named(text: string, docs: RulesDoc[]): (Doc & { at: number; end: number }) | undefined {
  const found: (Doc & { at: number; end: number })[] = [];
  for (const l of LAWS) {
    const m = l.alias.exec(text);
    if (m) found.push({ doc: docs.find((d) => d.law?.act === l.act), title: l.title, at: m.index, end: m.index + m[0].length });
  }
  const statute = /\bstatu(?:t|cie)\w*/i.exec(text);
  if (statute) found.push({ doc: docs.find((d) => d.kind === "statute"), title: "Statut", at: statute.index, end: statute.index + statute[0].length });
  for (const m of text.matchAll(/\bregulamin\w*|\breg\.(?=\s)/gi)) {
    const said = new Set(words(text.slice(m.index, m.index + 90)));
    const scored = docs
      .filter((d) => d.kind === "rules" || d.kind === "other")
      .map((doc) => ({ doc, n: words(doc.title).filter((w) => said.has(w)).length }))
      .sort((a, b) => b.n - a.n);
    const best = scored[0];
    // Two sets of rules match equally well: better to say so than to check the wrong one.
    if (best?.n && best.n > (scored[1]?.n ?? 0)) found.push({ doc: best.doc, title: best.doc.title, at: m.index, end: m.index + m[0].length });
    else if (scored.length === 1) found.push({ doc: best.doc, title: best.doc.title, at: m.index, end: m.index + m[0].length });
  }
  if (!found.length) {
    // Another act, e.g. "ustawy o ochronie danych osobowych".
    const other = /\b(?:ustaw\w*|rozporządz\w*|kodeks\w*|dyrektyw\w*|konstytucj\w*|RODO)(?:[ \u00a0]+[\p{L}–-]+){1,5}/iu.exec(text);
    if (other) found.push({ title: other[0], at: other.index, end: other.index + other[0].length });
  }
  return found.sort((a, b) => a.at - b.at)[0];
}

/** Narrows a paragraph to the cited ust. / pkt / lit.; undefined when there is no such unit. */
export function unitText(section: string, units: string): string | undefined {
  let t = section;
  for (const m of units.matchAll(new RegExp(`(§|ust\\.|pkt|lit\\.)\\s*(\\d+[a-z]?|[a-z])([${SUP_CLASS}]+|\\[\\w+\\]|\\^\\w+)?`, "gi"))) {
    const kind = m[1].toLowerCase();
    const want = canonRef(m[2] + (m[3] ?? ""));
    const mark =
      kind === "§"
        ? new RegExp(`(?:^|\\s)§\\s*(\\d+[a-z]?[${SUP_CLASS}]*)\\.\\s`, "g")
        : kind === "ust."
          ? new RegExp(`(?:^|\\n)\\s*(\\d+[a-z]?[${SUP_CLASS}]*)\\.(?:\\d+\\))?\\s`, "g")
          : kind === "pkt"
            ? new RegExp(`(?:^|\\n|:\\s)\\s*(\\d+[a-z]?[${SUP_CLASS}]*)\\)`, "g")
            : /(?:^|\n|:\s)\s*([a-z])\)/g;
    const all = [...t.matchAll(mark)];
    const i = all.findIndex((x) => canonRef(x[1]) === want);
    if (i < 0) return undefined;
    t = t.slice(all[i].index, all[i + 1]?.index ?? t.length).trim();
  }
  return t.trim();
}

function check(h: Hit, d: Doc | undefined): Citation {
  if (!d) return { raw: h.raw, status: "unclear" };
  if (!d.doc) return { raw: h.raw, status: "no-doc", docTitle: d.title };
  const base = { raw: h.raw, docId: d.doc.id, docTitle: d.doc.title };
  const sections = d.doc.sections.filter((s) => canonRef(s.ref) === canonRef(h.ref));
  if (!sections.length) return { ...base, status: "no-section" };
  for (const s of sections) {
    const text = unitText(s.text, h.units);
    if (text !== undefined) return { ...base, status: "ok", text };
  }
  return { ...base, status: "no-unit", text: sections[0].text };
}

/** Every rule cited in `text`, each once. */
export function checkCitations(text: string, rules: RulesDoc[]): Citation[] {
  const docs = rules.filter((r) => !r.supersededBy);
  const all = hits(text);
  const found: (Doc | undefined)[] = [];
  let next: Doc | undefined; // of the citation after this one, for "art. 61 i art. 62 Prawa budowlanego"
  for (let i = all.length - 1; i >= 0; i--) {
    const h = all[i];
    const gap = all[i + 1] ? text.slice(h.end, all[i + 1].start) : undefined;
    const joined = gap !== undefined && /^\s*(?:,|i|oraz|lub|w związku z|w zw\. z)?\s*$/i.test(gap);
    const until = Math.min(h.end + 110, all[i + 1]?.start ?? text.length);
    const after = text.slice(h.end, until).split(/[;\n]\s*\n|\.\s+(?=\p{Lu})|;/u)[0];
    const from = Math.max(h.start - 80, all[i - 1]?.end ?? 0);
    const before = text.slice(from, h.start).split("\n").at(-1)!; // a name in the line above is another sentence
    const b = named(before, docs);
    // "Statut § 23": the name stands right before the number.
    const adjacent = b && /^[\s(„"\p{L}\d,–-]{0,45}$/u.test(before.slice(b.end)) && !/[.;]\s/.test(before.slice(b.end)) ? b : undefined;
    const a = named(after, docs);
    const doc: Doc | undefined = joined && next ? next : a && (!adjacent || a.at <= 3) ? a : (adjacent ?? a);
    next = doc;
    found[i] = doc;
  }
  // "art. 5 ust. 2 tej ustawy": the act cited just before.
  all.forEach((h, i) => {
    if (i && /^\s*(?:tej(?:że)? ustawy|tego(?:ż)? (?:statutu|regulaminu|kodeksu))/i.test(text.slice(h.end))) found[i] = found[i - 1];
  });
  all.forEach((h, i) => {
    if (found[i] || !i) return;
    // "§ 2 ust. 1 lit. b, c; § 6 ust. 5": the same document goes on.
    if (/^(?:\s*(?:,|i|oraz)?\s*(?:lit\.|pkt|ust\.)?\s*(?:[a-z]|\d+)(?![\p{L}\d]))*\s*[,;]?\s*(?:i|oraz)?\s*$/iu.test(text.slice(all[i - 1].end, h.start))) found[i] = found[i - 1];
    // "§ 5 ust. 2 Regulaminu", when the letter has named one set of rules before.
    else if (/^\s*(?:tego |ww\. |w\/w |powyższego )?regulaminu(?![\p{L}])/iu.test(text.slice(h.end))) {
      const before = new Set(found.slice(0, i).filter((d) => d?.doc && (d.doc.kind === "rules" || d.doc.kind === "other")).map((d) => d!.doc!));
      if (before.size === 1) found[i] = found.slice(0, i).findLast((d) => d?.doc && before.has(d.doc));
    }
  });
  const out = all.map((h, i) => check(h, found[i]));
  const seen = new Set<string>();
  return out.filter((c) => {
    const k = `${canonRef(c.raw)}|${c.docId ?? c.docTitle ?? ""}`;
    return !seen.has(k) && seen.add(k);
  });
}
