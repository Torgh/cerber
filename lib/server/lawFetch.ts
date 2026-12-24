/**
 * Acts from the Sejm's public API (api.sejm.gov.pl/eli): the newest consolidated text of an act, split into articles.
 * Only the act's number is sent – nothing about the user or their cases.
 */
import { today } from "../dates";
import { LAWS, lawByKey } from "../laws";
import { saveLaw, type LawInput } from "../ops";
import { canonRef, splitLaw } from "../rules";
import type { RulesDoc } from "../types";
import { mutate, readDb } from "./db";
import { pdfText } from "./pdf";

const API = "https://api.sejm.gov.pl/eli/acts/";
const TIMEOUT_MS = 60_000;

interface ActRef {
  id: string;
  date?: string;
}
interface Act {
  title: string;
  announcementDate: string;
  inForce?: string;
  references?: Record<string, ActRef[]>;
}

async function get(path: string): Promise<Response> {
  let res: Response;
  try {
    res = await fetch(API + path, { cache: "no-store", signal: AbortSignal.timeout(TIMEOUT_MS) });
  } catch {
    throw new Error("Nie udało się połączyć z API Sejmu (api.sejm.gov.pl). Sprawdź internet i spróbuj ponownie.");
  }
  if (!res.ok) throw new Error(`API Sejmu: błąd ${res.status} dla ${path}.`);
  return res;
}

const num = (id: string) => id.split("/").slice(1).map(Number);

export interface FetchedLaw extends LawInput {
  /** Asked for, but not in the act. */
  missing: string[];
}

/**
 * `what`: a key from LAWS or an ELI id ("DU/2001/27"). `articles`: in place of the usual selection; `all` for
 * the whole act.
 */
export async function fetchLaw(what: string, opts: { articles?: string[]; all?: boolean } = {}): Promise<FetchedLaw> {
  const entry = lawByKey(what) ?? LAWS.find((l) => l.act === what);
  const act = entry?.act ?? what;
  if (!/^(DU|MP)\/\d{4}\/\d{1,5}$/.test(act)) throw new Error(`Nieznana ustawa „${what}”. Podaj klucz (${LAWS.map((l) => l.key).join(", ")}) albo identyfikator, np. DU/2001/27.`);

  const base = (await (await get(act)).json()) as Act;
  if (base.inForce === "NOT_IN_FORCE") throw new Error(`Akt ${act} już nie obowiązuje: ${base.title}`);
  const texts = (base.references?.["Inf. o tekście jednolitym"] ?? []).map((r) => r.id).sort((a, b) => num(b)[0] - num(a)[0] || num(b)[1] - num(a)[1]);
  const textId = texts[0] ?? act;
  const info = textId === act ? base : ((await (await get(textId)).json()) as Act);
  const pdf = new Uint8Array(await (await get(`${textId}/text.pdf`)).arrayBuffer());
  const all = splitLaw((await pdfText(pdf)).join("\n\n"));
  if (!all.length) throw new Error(`Nie udało się podzielić tekstu ${textId} na artykuły.`);

  const wanted = opts.all ? undefined : (opts.articles ?? entry?.articles);
  const keys = wanted && new Set(wanted.map((a) => canonRef(`art. ${a.replace(/^\s*art\.?\s*/i, "")}`)));
  const sections = keys ? all.filter((s) => keys.has(canonRef(s.ref))) : all;
  const found = new Set(sections.map((s) => canonRef(s.ref)));
  return {
    title: entry?.title ?? base.title.replace(/^Ustawa z dnia .*? r\.\s*(-\s*)?/, "").replace(/\.$/, ""),
    sections,
    law: {
      act,
      text: textId,
      date: info.announcementDate,
      partial: keys ? true : undefined,
      amendedBy: (base.references?.["Akty zmieniające"] ?? [])
        .filter((r) => r.date && r.date > info.announcementDate)
        .map((r) => ({ act: r.id, date: r.date! }))
        .sort((a, b) => a.date.localeCompare(b.date)),
      checkedAt: today(),
    },
    missing: keys ? [...keys].filter((k) => !found.has(k)) : [],
  };
}

/**
 * Downloads an act and saves it. An act stored only in part keeps the articles it has: they are taken again from the
 * same text, so a newer consolidated text never drops one or leaves an outdated one behind.
 */
export async function importLaw(what: string, extra?: string[]): Promise<{ doc: RulesDoc; missing: string[]; updated: boolean }> {
  const entry = lawByKey(what) ?? LAWS.find((l) => l.act === what);
  const old = (await readDb()).rules.find((r) => r.law?.act === (entry?.act ?? what) && !r.supersededBy);
  const all = (old && !old.law!.partial) || (!extra?.length && !entry?.articles);
  const articles = [...(old?.sections.map((s) => s.ref) ?? []), ...(extra?.length ? extra : (entry?.articles ?? []))];
  const { missing, ...law } = await fetchLaw(what, all ? { all } : { articles });
  const doc = await mutate((db) => saveLaw(db, law));
  return { doc, missing, updated: !!old && old.law!.text !== law.law.text };
}
