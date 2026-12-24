/**
 * What a cooperative usually says instead of settling a matter, and how to answer: a paragraph, what to ask for and
 * the provision behind it. A provision is cited only when its text is in the database. An excuse found by its words is
 * only a hint; it goes into a letter when the user (or Claude, in the analysis) picks it.
 */
import { filingRule } from "./filing";
import { fold } from "./rules";
import { provisionCite, provisionText, type Provision, type Support } from "./topics";
import type { Case, CaseEvent, Category, Db, ExcuseKey } from "./types";

interface Excuse {
  key: ExcuseKey;
  label: string;
  /** Starts of words or phrases, without Polish letters. */
  words: RegExp;
  text: string;
  demand: string;
  basis?: (Provision & { only?: Category[] })[];
}

export const EXCUSES: Excuse[] = [
  {
    key: "no_money",
    label: "Brak środków",
    words: /brak\w* (?:srodk|fundusz|pieniedz)|niewystarczajac\w* srodk|ograniczon\w* srodk|w miare (?:posiadanych )?srodk/,
    text: "Powołanie się na brak środków nie rozstrzyga sprawy, bo nie podano żadnych kwot ani terminu.",
    demand: "podanie kwoty przewidzianej na ten cel w planie, salda funduszu remontowego nieruchomości i terminu wykonania",
    basis: [
      { law: "pb", article: "61", unit: "pkt 1", claim: "właściciel lub zarządca ma obowiązek utrzymywać i użytkować budynek zgodnie z zasadami z art. 5 ust. 2 tej ustawy", only: ["defect"] },
      { law: "usm", article: "4", unit: "ust. 4¹", claim: "zarząd prowadzi odrębnie dla każdej nieruchomości ewidencję i rozliczenie wpływów i wydatków funduszu remontowego" },
    ],
  },
  {
    key: "in_progress",
    label: "Sprawa jest w toku",
    words: /w trakcie (?:realizacji|zalatwi|rozpatr)|sprawa (?:jest )?w toku|(?:prace|dzialania) (?:sa )?w toku|szuka\w* wykonawc|zostani\w* (?:wykonan|zrealizowan|rozpatrzon)/,
    text: "Informacja, że sprawa jest w toku, bez dat nie pozwala sprawdzić, czy cokolwiek zrobiono.",
    demand: "podanie, co już zrobiono i kiedy, kto prowadzi sprawę oraz daty jej zakończenia",
  },
  {
    key: "use_form",
    label: "Trzeba złożyć na wzorze",
    words: /na (?:wlasciwym |odpowiednim |obowiazujacym )?(?:wzorze|formularzu|druku)|wedlug wzoru|wzor wniosku/,
    text: "Odesłanie do wzoru nie zwalnia ze wskazania, z czego wynika obowiązek jego użycia.",
    demand: "wskazanie przepisu, który wymaga wzoru, przesłanie mi tego wzoru i potwierdzenie, że poza formą wniosek nie ma braków",
  },
  {
    key: "gdpr",
    label: "Ochrona danych (RODO)",
    words: /rodo\b|ochron\w* danych|danych osobowych|tajemnic/,
    text: "Ogólne powołanie się na ochronę danych nie uzasadnia odmowy całości. Dane osób trzecich można zasłonić, a resztę dokumentu udostępnić.",
    demand: "wydanie dokumentów z zasłoniętymi danymi osób trzecich albo wskazanie, osobno dla każdego dokumentu, podstawy odmowy",
    basis: [
      { law: "usm", article: "8¹", unit: "ust. 1", claim: "członek spółdzielni ma prawo do kopii uchwał i protokołów organów, protokołów lustracji, rocznych sprawozdań finansowych oraz faktur i umów z osobami trzecimi", only: ["documents"] },
      { law: "ps", article: "18", unit: "§ 3", claim: "odmowa wglądu do umów wymaga formy pisemnej", only: ["documents"] },
    ],
  },
  {
    key: "admin_signed",
    label: "Podpisała administracja, nie organ",
    words: /(?!)/, // from the signature, not from words
    text: "Pismo podpisała administracja lub biuro, a nie organ Spółdzielni.",
    demand: "stanowisko Zarządu podpisane przez Zarząd",
    basis: [{ law: "ps", article: "48", unit: "§ 1", claim: "zarząd kieruje działalnością spółdzielni oraz reprezentuje ją na zewnątrz" }],
  },
  {
    key: "not_ours",
    label: "To nie nasz obowiązek",
    words: /nie (?:lezy|nalezy) (?:to )?(?:w|do) (?:gestii|obowiazk|kompetencj|zakres)|we wlasnym zakresie|obciaza (?:lokatora|czlonka|wlasciciela|uzytkownika)|na koszt (?:lokatora|czlonka|wlasciciela|uzytkownika)/,
    text: "Nie wskazano, z czego wynika, że obowiązek nie należy do Spółdzielni.",
    demand: "wskazanie konkretnego przepisu statutu lub regulaminu, który dzieli ten obowiązek między Spółdzielnię a użytkownika lokalu",
  },
  {
    key: "no_fault_found",
    label: "Nie stwierdzono usterki lub naruszenia",
    words: /nie stwierdz|bez (?:uszkodzen|zastrzezen|nieprawidlow)|nie potwierdz/,
    text: "Ta ocena jest sprzeczna z moim zgłoszeniem, a w piśmie nie podano, na czym się opiera.",
    demand: "przekazanie kopii protokołu lub notatki z oględzin: data, osoba i jej uprawnienia, zakres sprawdzenia i ustalenia",
  },
];

export const excuseByKey = (key: ExcuseKey) => EXCUSES.find((x) => x.key === key)!;

/** Excuses in a reply: those saved in its analysis, then those its text suggests. */
export function excusesIn(e?: CaseEvent): { key: ExcuseKey; saved: boolean }[] {
  if (!e) return [];
  const a = e.analysis;
  const saved = a?.excuses ?? [];
  const text = fold([e.description, a?.summary, ...(a?.points ?? []).map((p) => p.note)].filter(Boolean).join("\n"));
  const signer = a?.formal?.signer;
  const found = EXCUSES.filter((x) => (x.key === "admin_signed" ? signer === "admin" || signer === "other" : x.words.test(text))).map((x) => x.key);
  return [...saved.map((key) => ({ key, saved: true })), ...found.filter((k) => !saved.includes(k)).map((key) => ({ key, saved: false }))];
}

export function excuseSupport(x: Excuse, category: Category, db: Pick<Db, "rules">): Support[] {
  return (x.basis ?? []).flatMap((p) => {
    const text = !p.only || p.only.includes(category) ? provisionText(p, db.rules) : undefined;
    return text ? [{ cite: provisionCite(p), claim: p.claim, text }] : [];
  });
}

/** When the cooperative is right: better to comply than to argue. */
export function excuseCaution(key: ExcuseKey, db: Pick<Db, "filingRules">, c: Case): string | undefined {
  const rule = filingRule(db, c.category);
  return key === "use_form" && rule?.form ? `Regulamin rzeczywiście tego wymaga: ${rule.form} (${rule.source}). Szybciej będzie złożyć na wzorze.` : undefined;
}
