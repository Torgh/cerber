/**
 * Common problems with a housing cooperative: how to recognise one, who to write to, what to ask for and which
 * provisions support it. A provision gets into a letter only when its text is in the database (see topicBasis), so a
 * letter never cites an act the user cannot check. `claim` paraphrases the provision named beside it.
 */
import { unitText } from "./citations";
import { lawByKey, type LawKey } from "./laws";
import { canonRef, fold } from "./rules";
import type { Addressee, Category, RulesDoc } from "./types";

export interface Provision {
  law: LawKey;
  /** "62", "8¹" */
  article: string;
  /** "ust. 1 pkt 2" */
  unit?: string;
  claim: string;
}

export interface Topic {
  key: string;
  label: string;
  category: Category;
  addressee: Addressee;
  urgent?: boolean;
  /** Starts of words, without Polish letters. */
  words: string[];
  demands: string[];
  basis: Provision[];
  /** Words to look for in the cooperative's own rules. */
  search: string;
  /** An outside body that can act when the cooperative does not. */
  outside?: { name: string; when: string; basis?: Provision };
}

const SAFE: Provision = { law: "pb", article: "61", unit: "pkt 1", claim: "właściciel lub zarządca ma obowiązek utrzymywać i użytkować budynek zgodnie z zasadami z art. 5 ust. 2 tej ustawy" };
const CONDITION: Provision = { law: "pb", article: "5", unit: "ust. 2", claim: "budynek trzeba utrzymywać w należytym stanie technicznym" };
const FIVE_YEARS: Provision = { law: "pb", article: "62", unit: "ust. 1 pkt 2", claim: "co najmniej raz na 5 lat trzeba skontrolować stan techniczny budynku, w tym instalację elektryczną" };
const YEARLY: Provision = { law: "pb", article: "62", unit: "ust. 1 pkt 1", claim: "co najmniej raz w roku trzeba sprawdzić stan techniczny elementów budynku i instalacji, w tym gazowych i przewodów kominowych" };
const PROTOCOL: Provision = { law: "pb", article: "62a", unit: "ust. 1", claim: "z kontroli sporządza się protokół" };
const REPAIR: Provision = { law: "pb", article: "70", unit: "ust. 1", claim: "uszkodzenia stwierdzone w kontroli, które mogą zagrażać ludziom lub mieniu, trzeba usunąć w jej czasie lub bezpośrednio po niej" };
const SUPERVISION = {
  name: "Powiatowy Inspektorat Nadzoru Budowlanego",
  when: "gdy stan budynku lub instalacji może zagrażać ludziom albo mieniu, a spółdzielnia nie reaguje",
  basis: { law: "pb", article: "66", unit: "ust. 1", claim: "organ nadzoru budowlanego nakazuje w drodze decyzji usunięcie nieprawidłowości" } as Provision,
};

export const TOPICS: Topic[] = [
  {
    key: "electric",
    label: "Instalacja elektryczna, oświetlenie",
    category: "defect",
    addressee: "board",
    urgent: true,
    words: ["elektr", "przepal", "zwegl", "przewod elek", "oswietl", "iskrz", "gniazd", "lampa", "oprawa", "zwarci", "porazen"],
    demands: [
      "niezwłoczne odłączenie uszkodzonego elementu od zasilania i zabezpieczenie miejsca",
      "oględziny przez osobę z odpowiednimi uprawnieniami i przekazanie mi kopii protokołu (data, wykonawca, numer uprawnień, ustalenia)",
      "naprawę lub wymianę uszkodzonych elementów",
      "podanie daty i wyniku ostatniej okresowej kontroli instalacji elektrycznej",
    ],
    basis: [SAFE, CONDITION, FIVE_YEARS, PROTOCOL, REPAIR],
    search: "instalacja elektryczna oświetlenie części wspólne",
    outside: SUPERVISION,
  },
  {
    key: "gas",
    label: "Gaz, wentylacja, kominy",
    category: "defect",
    addressee: "board",
    urgent: true,
    words: ["gaz", "wentyl", "komin", "spalin", "czad", "ciag "],
    demands: [
      "niezwłoczne sprawdzenie instalacji przez osobę z odpowiednimi uprawnieniami",
      "usunięcie nieprawidłowości i pisemne potwierdzenie, że instalacja jest bezpieczna",
      "przekazanie kopii protokołu ostatniej rocznej kontroli",
    ],
    basis: [SAFE, CONDITION, YEARLY, PROTOCOL, REPAIR],
    search: "instalacja gazowa wentylacja przegląd",
    outside: SUPERVISION,
  },
  {
    key: "leak",
    label: "Przeciek, zalanie, wilgoć",
    category: "defect",
    addressee: "board",
    words: ["przeciek", "ciekn", "zalan", "zalew", "wilgo", "grzyb", "plesn", "pion ", "pionu", "zaciek", "rura", "kanaliz"],
    demands: [
      "ustalenie przyczyny i usunięcie przecieku lub źródła wilgoci",
      "oględziny z moim udziałem i spisanie protokołu szkody",
      "naprawienie szkód powstałych w lokalu albo wskazanie ubezpieczyciela i numeru polisy",
      "podanie terminu wykonania prac",
    ],
    basis: [SAFE, CONDITION, YEARLY],
    search: "naprawa instalacja wodociągowa kanalizacyjna pion obowiązki spółdzielni",
    outside: SUPERVISION,
  },
  {
    key: "structure",
    label: "Dach, elewacja, balkon, konstrukcja",
    category: "defect",
    addressee: "board",
    words: ["dach", "elewac", "balkon", "tynk", "pekni", "strop", "schod", "nawierzchni", "docieplen", "rynn"],
    demands: ["oględziny i ocenę stanu technicznego przez osobę z uprawnieniami budowlanymi", "zabezpieczenie miejsca, jeśli zagraża ludziom", "naprawę i podanie jej terminu", "przekazanie kopii protokołu ostatniej kontroli okresowej w zakresie tego elementu"],
    basis: [SAFE, CONDITION, YEARLY, PROTOCOL, REPAIR],
    search: "remont dach elewacja balkon naprawa",
    outside: SUPERVISION,
  },
  {
    key: "equipment",
    label: "Winda, domofon, ogrzewanie, brama",
    category: "defect",
    addressee: "board",
    words: ["wind", "dzwig", "domofon", "ogrzew", "grzejnik", "kaloryf", "ciepla woda", "brama", "zapor", "szlaban", "monitoring"],
    demands: ["usunięcie usterki i podanie terminu naprawy", "wyjaśnienie przyczyny, jeśli usterka się powtarza"],
    basis: [SAFE, CONDITION],
    search: "domofon dźwig ogrzewanie szlaban brama naprawa",
  },
  {
    key: "vehicle",
    label: "Porzucony pojazd, odpady",
    category: "complaint",
    addressee: "board",
    words: ["wrak", "porzucon", "pojazd", "samochod", " auto", "auta", "odpad", "smiec", "gruz"],
    demands: [
      "ustalenie i wezwanie właściciela do usunięcia pojazdu lub odpadów",
      "ocenę przez rzeczoznawcę, czy pojazd nadaje się do użytku, jeśli jest potrzebna do dalszych kroków",
      "wystąpienie do właściwego organu miasta o usunięcie oraz podanie mi daty i sygnatury wniosku",
      "pisemną informację o podjętych krokach",
    ],
    basis: [
      { law: "odpady", article: "26", unit: "ust. 1", claim: "posiadacz odpadów musi je niezwłocznie usunąć z miejsca, które nie jest do tego przeznaczone" },
      { law: "odpady", article: "26", unit: "ust. 2", claim: "gdy tego nie zrobi, wójt, burmistrz lub prezydent miasta nakazuje usunięcie w drodze decyzji" },
    ],
    search: "parkowanie pojazdów nieużywanych usunięcie na koszt właściciela",
    outside: {
      name: "Urząd miasta, wydział środowiska",
      when: "gdy pojazd lub rzeczy są odpadem, a nikt ich nie usuwa",
      basis: { law: "odpady", article: "26", unit: "ust. 2", claim: "prezydent miasta nakazuje usunięcie odpadów" },
    },
  },
  {
    key: "documents",
    label: "Kopie dokumentów, wgląd",
    category: "documents",
    addressee: "board",
    words: ["dokument", "kopi", "wglad", "uchwal", "protokol", "faktur", "umow", "sprawozdan"],
    demands: ["wydanie kopii następujących dokumentów: [wymień dokumenty i lata]", "podanie kosztu kopii i numeru rachunku przed ich sporządzeniem", "w razie odmowy pisemną odmowę z uzasadnieniem, osobno dla każdego dokumentu"],
    basis: [
      { law: "usm", article: "8¹", unit: "ust. 1", claim: "członek spółdzielni ma prawo do kopii uchwał i protokołów organów, protokołów lustracji, rocznych sprawozdań finansowych oraz faktur i umów z osobami trzecimi" },
      { law: "usm", article: "8¹", unit: "ust. 3", claim: "statut, regulaminy, uchwały, protokoły i sprawozdanie finansowe powinny być udostępnione na stronie internetowej spółdzielni" },
      { law: "ps", article: "18", unit: "§ 3", claim: "odmowa wglądu do umów wymaga formy pisemnej" },
    ],
    search: "udostępnianie dokumentów członkom wniosek kopie",
  },
  {
    key: "funds",
    label: "Fundusz remontowy, koszty nieruchomości",
    category: "documents",
    addressee: "board",
    words: ["fundusz", "remontow", "koszty nieruch", "gzm", "saldo", "plan gospod", "plan remont"],
    demands: ["przedstawienie rozliczenia wpływów i wydatków funduszu remontowego mojej nieruchomości za lata [podaj lata]", "przedstawienie przychodów i kosztów eksploatacji tej nieruchomości za ten sam okres", "podanie aktualnego salda funduszu remontowego nieruchomości"],
    basis: [
      { law: "usm", article: "4", unit: "ust. 4¹", claim: "zarząd prowadzi odrębnie dla każdej nieruchomości ewidencję i rozliczenie przychodów i kosztów oraz wpływów i wydatków funduszu remontowego" },
      { law: "usm", article: "8¹", unit: "ust. 1", claim: "członek spółdzielni ma prawo do kopii uchwał, protokołów i rocznych sprawozdań finansowych" },
    ],
    search: "fundusz remontowy nieruchomość ewidencja rozliczenie",
  },
  {
    key: "fees",
    label: "Opłaty, podwyżka, rozliczenie mediów",
    category: "billing",
    addressee: "board",
    words: ["oplat", "podwyzk", "czynsz", "rozlicz", "doplat", "nadplat", "wodomierz", "licznik", "zaliczk"],
    demands: ["przedstawienie kalkulacji opłat i sposobu wyliczenia kwoty", "korektę rozliczenia, jeśli zawiera błąd", "wskazanie uchwały lub regulaminu, na których opiera się naliczenie"],
    basis: [
      { law: "usm", article: "4", unit: "ust. 6⁴", claim: "na żądanie członka lub właściciela lokalu spółdzielnia ma obowiązek przedstawić kalkulację wysokości opłat" },
      { law: "usm", article: "4", unit: "ust. 7", claim: "o zmianie opłat trzeba zawiadomić co najmniej 3 miesiące naprzód na koniec miesiąca, a zmiana wymaga pisemnego uzasadnienia" },
    ],
    search: "opłaty rozliczenie reklamacja termin woda ciepło",
  },
  {
    key: "noise",
    label: "Hałas, uciążliwi sąsiedzi",
    category: "complaint",
    addressee: "board",
    words: ["halas", "glosn", "cisza nocn", "sasiad", "imprez", "uciazliw", "drgani"],
    demands: ["podjęcie działań wobec osoby naruszającej porządek domowy", "pisemną informację o podjętych krokach"],
    basis: [{ law: "kc", article: "144", claim: "właściciel nieruchomości powinien powstrzymywać się od działań, które zakłócałyby korzystanie z nieruchomości sąsiednich ponad przeciętną miarę" }],
    search: "cisza nocna hałas porządek domowy zakłócanie",
  },
  {
    key: "cleaning",
    label: "Porządek, zieleń, części wspólne",
    category: "complaint",
    addressee: "admin",
    words: ["brud", "sprzat", "czystos", "zielen", "krzak", "drzew", "traw", "snieg", "lod ", "suszarn", "piwnic", "klatk"],
    demands: ["usunięcie zgłoszonych nieprawidłowości", "podanie terminu i osoby odpowiedzialnej"],
    basis: [],
    search: "czystość porządek klatki schodowe tereny zielone obowiązki administracji",
  },
  {
    key: "other",
    label: "Inna sprawa",
    category: "other",
    addressee: "board",
    words: [],
    demands: ["[napisz, czego żądasz]"],
    basis: [],
    search: "",
  },
];

export const topicByKey = (key?: string) => TOPICS.find((t) => t.key === key);

/** The topic whose words appear most often in the text; "other" when none does. */
export function guessTopic(text: string): Topic {
  const t = ` ${fold(text)} `;
  let best = topicByKey("other")!;
  let top = 0;
  for (const x of TOPICS) {
    const n = x.words.filter((w) => t.includes(w)).length;
    if (n > top) [best, top] = [x, n];
  }
  return best;
}

export interface Support {
  /** "art. 62 ust. 1 pkt 2 ustawy Prawo budowlane" */
  cite: string;
  claim: string;
  /** The provision itself, from the database. */
  text: string;
}

export function provisionCite(p: Provision): string {
  return ["art.", p.article, p.unit, lawByKey(p.law)!.cite].filter(Boolean).join(" ");
}

export function provisionText(p: Provision, rules: RulesDoc[]): string | undefined {
  const doc = rules.find((r) => r.law?.act === lawByKey(p.law)!.act && !r.supersededBy);
  const s = doc?.sections.find((x) => canonRef(x.ref) === canonRef(`art. ${p.article}`));
  return s && unitText(s.text, p.unit ?? "");
}

/** The provisions of a topic found in the database, and the acts to download for the others. */
export function topicBasis(topic: Topic, rules: RulesDoc[]): { support: Support[]; missing: LawKey[] } {
  const support: Support[] = [];
  const missing = new Set<LawKey>();
  for (const p of topic.basis) {
    const text = provisionText(p, rules);
    if (text) support.push({ cite: provisionCite(p), claim: p.claim, text });
    else missing.add(p.law);
  }
  return { support, missing: [...missing] };
}
