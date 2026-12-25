/** What to check before a letter goes out: the right body, the right sender, the required form, sound citations. */
import { daysBetween, plDays } from "./dates";
import { checkCitations, CITATION_LABEL } from "./citations";
import { filingRule, memberNeeded, organOf, replyRule } from "./filing";
import { scopedDb } from "./scope";
import { ADDRESSEE_LABEL, type Case, type Db, type Draft } from "./types";

export interface Check {
  /** "bad": fix it first; "warn": have a look; "ok": checked. */
  level: "bad" | "warn" | "ok";
  text: string;
}

/** Dotted or underlined blanks ("Wrocław, dnia ........"), but not the line to sign on. */
function blanks(body: string): string[] {
  const lines = body.split("\n");
  return lines.flatMap((l, i) => {
    if (!/\.{5,}|…{2,}|_{4,}/.test(l)) return [];
    if (/podpis/i.test(l) || /^\s*\(?.{0,20}podpis/i.test(lines[i + 1] ?? "")) return [];
    const at = l.search(/\.{5,}|…{2,}|_{4,}/);
    return [`„${l.slice(0, at).trim().slice(-40).trim() || "puste miejsce"} …”`];
  });
}

const PLACEHOLDER = /\[(?!\d+\])[^\]\n]{3,80}\]/g;

/** What is still blank in a letter: [placeholders] and dotted lines. Such a letter must not go out by e-mail. */
export function emptyFields(body: string): string[] {
  return [...new Set([...(body.match(PLACEHOLDER) ?? []), ...blanks(body)])];
}

export function presend(db: Db, c: Case, d: Draft, today: string): Check[] {
  db = scopedDb(db, c);
  const out: Check[] = [];
  const add = (level: Check["level"], text: string) => out.push({ level, text });

  const gaps = [...new Set(d.body.match(PLACEHOLDER) ?? [])];
  if (gaps.length) add("bad", `Uzupełnij: ${gaps.join(", ")}`);

  const empty = [...new Set(blanks(d.body))];
  if (empty.length) add("bad", `Wypełnij wykropkowane miejsca: ${empty.join(", ")}`);

  const kind = d.kind ?? "letter";
  const to = organOf(kind, d.addressee);
  if (!to) add("warn", "Nie wybrano adresata – od niego zależy termin odpowiedzi.");
  else {
    const rule = replyRule(db, c.category, kind, to);
    if (to === "external") add("ok", `Adresat: ${d.authority ?? "organ zewnętrzny"}. Termin odpowiedzi ustawisz ręcznie.`);
    else if (d.replyDays) add("ok", `Adresat: ${ADDRESSEE_LABEL[to]}. Termin odpowiedzi wyznaczony w piśmie: ${plDays(d.replyDays)}.`);
    else if (rule) add("ok", `Adresat: ${ADDRESSEE_LABEL[to]}. Termin odpowiedzi z zapisanej reguły: ${rule.source}.`);
    else add("warn", `Adresat: ${ADDRESSEE_LABEL[to]}. Brak reguły terminu – ustaw ją w Regulaminach albo podaj termin przy wysyłce.`);
  }

  if (d.cc?.length) add("ok", `Do wiadomości: ${d.cc.map((x) => ADDRESSEE_LABEL[x]).join(", ")}. Termin odpowiedzi liczy się tylko dla adresata.`);

  const sender = db.people.find((p) => p.id === d.senderId);
  const filing = to === "external" ? undefined : filingRule(db, c.category);
  if (!sender) add(filing?.memberOnly ? "bad" : "warn", `Nie wybrano nadawcy${filing?.memberOnly ? `, a taki wniosek składa członek (${filing.source})` : ""}.`);
  else if (filing?.memberOnly && sender.role !== "member") add("bad", `Taki wniosek składa członek spółdzielni (${filing.source}), a nadawcą jest ${sender.name}.`);
  else if (sender.role === "proxy") add("warn", `Pisze pełnomocnik${sender.proxyScope ? ` (zakres: ${sender.proxyScope})` : ""}. Sprawdź, czy pełnomocnictwo obejmuje tę sprawę, i dołącz je.`);
  else add("ok", `Nadawca: ${sender.name}.`);
  const why = !filing?.memberOnly && to !== "external" && sender && sender.role !== "member" ? memberNeeded(db, c) : undefined;
  if (why) add("warn", `Wniosek może złożyć tylko członek (${why}), a nadawcą jest ${sender!.name}.`);
  if (filing?.form) add("warn", `Wymagana forma: ${filing.form} (${filing.source}).`);

  const cites = checkCitations(d.body, db.rules);
  const bad = cites.filter((x) => x.status !== "ok");
  for (const x of bad) add(x.status === "no-unit" || x.status === "no-section" ? "bad" : "warn", `${x.raw}${x.docTitle ? ` (${x.docTitle})` : ""}: ${CITATION_LABEL[x.status]}`);
  if (cites.length && !bad.length) add("ok", `Przepisy: ${cites.length} z ${cites.length} znalezione w bazie. Przeczytaj, czy mówią to, co pismo.`);

  for (const doc of db.rules.filter((r) => cites.some((x) => x.docId === r.id))) {
    const since = doc.law?.amendedBy?.filter((x) => x.date <= today) ?? [];
    if (since.length) add("warn", `${doc.title}: po tekście w bazie weszły w życie zmiany (${since.length}). Porównaj powołany przepis z ISAP.`);
  }

  if (d.group && !d.files?.length) add("warn", "Pismo zbiorowe: wydrukuj listę podpisów, zbierz podpisy i dodaj jej skan do projektu.");
  else if (/załącz/i.test(d.body) && !d.files?.length) add("warn", "Pismo wspomina o załącznikach, a do projektu nie dodano plików.");
  const appeal = c.deadlines.find((x) => x.appeal && x.party === "me" && !x.doneAt && !x.dropped);
  if (kind === "appeal" && appeal && appeal.due < today) add("bad", `Termin na odwołanie minął (${appeal.source ?? "statut"}). Rozważ skargę zamiast odwołania.`);
  const age = daysBetween((d.editedAt ?? d.at).slice(0, 10), today);
  if (age >= 14) add("warn", `Projekt ma ${age} dni – sprawdź, czy opis i daty są aktualne.`);
  return out;
}
