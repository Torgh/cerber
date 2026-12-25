/**
 * Common problems with a housing cooperative: how to recognise one, who to write to, what to ask for and which
 * provisions support it. A provision gets into a letter only when its text is in the database (see topicBasis), so a
 * letter never cites an act the user cannot check. `claim` paraphrases the provision named beside it.
 */
import { unitText } from "./citations";
import { lawByKey, type LawKey } from "./laws";
import { canonRef, fold, searchRules } from "./rules";
import type { Addressee, Category, RulesDoc } from "./types";

export interface Provision {
  law: LawKey;
  /** "62", "8¹" */
  article: string;
  /** "ust. 1 pkt 2" */
  unit?: string;
  claim: string;
  /** Points it speaks to, by starts of words: "protokół" → the duty to write one. */
  about?: string[];
  /** Depends on facts Cerber does not know: offered, never picked by itself. */
  optional?: boolean;
}

export interface Topic {
  key: string;
  label: string;
  category: Category;
  addressee: Addressee;
  urgent?: boolean;
  /** Words of a plain nuisance in an urgent topic ("brak światła"): alone they are no danger. */
  mild?: string[];
  /** Starts of words, without Polish letters; `strong` ones decide what the problem is about. */
  strong: string[];
  words: string[];
  demands: string[];
  /** Demands for one side of the topic only, when the words name that side and not the other. */
  narrow?: { words: string[]; demands: string[] }[];
  basis: Provision[];
  /** Words to look for in the cooperative's own rules. */
  search: string;
  /** What the user should know before writing. */
  note?: string;
  /** An outside body that can act when the cooperative does not. */
  outside?: { name: string; when: string; basis?: Provision };
}

const SAFE: Provision = { law: "pb", article: "61", unit: "pkt 1", claim: "właściciel lub zarządca ma obowiązek utrzymywać i użytkować budynek zgodnie z zasadami z art. 5 ust. 2 tej ustawy", about: ["stan ", "zabezpiecz", "odlacz", "napraw", "remont"] };
const CONDITION: Provision = { law: "pb", article: "5", unit: "ust. 2", claim: "budynek trzeba utrzymywać w należytym stanie technicznym", about: ["stan ", "remont"] };
const FIVE_YEARS: Provision = { law: "pb", article: "62", unit: "ust. 1 pkt 2", claim: "co najmniej raz na 5 lat trzeba skontrolować stan techniczny budynku, w tym instalację elektryczną", about: ["kontrol", "przeglad"] };
const YEARLY: Provision = { law: "pb", article: "62", unit: "ust. 1 pkt 1", claim: "co najmniej raz w roku trzeba sprawdzić stan techniczny elementów budynku i instalacji, w tym gazowych i przewodów kominowych", about: ["kontrol", "przeglad"] };
const PROTOCOL: Provision = { law: "pb", article: "62a", unit: "ust. 1", claim: "z kontroli sporządza się protokół", about: ["protok", "kontrol"] };
const REPAIR: Provision = { law: "pb", article: "70", unit: "ust. 1", claim: "uszkodzenia stwierdzone w kontroli, które mogą zagrażać ludziom lub mieniu, trzeba usunąć w jej czasie lub bezpośrednio po niej", about: ["napraw", "wymian", "usuni", "odlacz"] };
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
    mild: ["swiatl", "zarow", "oswietl", "lamp"],
    strong: ["przepal", "zwegl", "iskrz", "zwarci", "porazen", "oswietl", "lamp"],
    words: ["elektr", "przewod", "gniazd", "opraw", "swiatl"],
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
    strong: ["gaz", "wentyl", "komin", "spalin", "czad"],
    words: ["ciag "],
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
    strong: ["kaluz", "przeciek", "ciekn", "wyciek", "zalan", "zalal", "zalew", "zaciek", "kanaliz", "plesn", "grzyb"],
    words: ["wilgo", "pion ", "pionu", "rur", "kapie"],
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
    strong: ["dach", "elewac", "balkon", "tynk", "strop", "barier", "porecz", "docieplen", "rynn"],
    words: ["pekni", "schod", "scian", "konstrukc"],
    demands: ["oględziny i ocenę stanu technicznego przez osobę z uprawnieniami budowlanymi", "zabezpieczenie miejsca, jeśli zagraża ludziom", "naprawę i podanie jej terminu", "przekazanie kopii protokołu ostatniej kontroli okresowej w zakresie tego elementu"],
    basis: [SAFE, CONDITION, YEARLY, PROTOCOL, REPAIR],
    search: "remont dach elewacja balkon naprawa",
    outside: SUPERVISION,
  },
  {
    key: "equipment",
    label: "Winda, domofon, brama, monitoring",
    category: "defect",
    addressee: "board",
    strong: ["wind", "dzwig", "domofon", "brama", "bramy", "zapor", "szlaban", "monitoring"],
    words: ["klucz", "pilot", "kamer"],
    demands: ["usunięcie usterki i podanie terminu naprawy", "wyjaśnienie przyczyny, jeśli usterka się powtarza"],
    basis: [SAFE, CONDITION],
    search: "domofon dźwig winda szlaban brama",
  },
  {
    key: "doors",
    label: "Drzwi, okna, szyby, zamki",
    category: "defect",
    addressee: "board",
    strong: ["drzwi", "okno", "okna ", "okien", "szyba", "szybe", "szyby ", "zamek ", "zamka ", "klamk", "samozamyk"],
    words: ["wejsci", "rozbit"],
    demands: ["naprawę lub wymianę uszkodzonego elementu i podanie jej terminu", "zabezpieczenie miejsca do czasu naprawy"],
    basis: [SAFE, CONDITION],
    search: "drzwi wejściowe okna klatka schodowa naprawa wymiana",
  },
  {
    key: "vehicle",
    label: "Porzucony pojazd, odpady",
    category: "complaint",
    addressee: "board",
    strong: ["wrak", "porzucon", "gruz", "bez tablic"],
    words: ["pojazd", "samochod", "auto ", "auta ", "odpad", "parking"],
    demands: [
      "ustalenie i wezwanie właściciela do usunięcia pojazdu lub odpadów",
      "ocenę przez rzeczoznawcę, czy pojazd nadaje się do użytku, jeśli jest potrzebna do dalszych kroków",
      "wystąpienie do właściwego organu miasta o usunięcie oraz podanie mi daty i sygnatury wniosku",
      "pisemną informację o podjętych krokach",
    ],
    basis: [
      { law: "odpady", article: "26", unit: "ust. 1", claim: "posiadacz odpadów musi je niezwłocznie usunąć z miejsca, które nie jest do tego przeznaczone", about: ["usuni", "wezwan", "wlasciciel"] },
      { law: "odpady", article: "26", unit: "ust. 2", claim: "gdy tego nie zrobi, wójt, burmistrz lub prezydent miasta nakazuje usunięcie w drodze decyzji", about: ["wniosek", "decyz", "wydzial", "srodowisk"] },
    ],
    search: "parkowanie pojazdów nieużywanych usunięcie na koszt właściciela",
    outside: {
      name: "Urząd miasta, wydział środowiska",
      when: "gdy pojazd lub rzeczy są odpadem, a nikt ich nie usuwa",
      basis: { law: "odpady", article: "26", unit: "ust. 2", claim: "prezydent miasta nakazuje usunięcie odpadów" },
    },
  },
  {
    key: "waste",
    label: "Śmieci, altana śmietnikowa",
    category: "complaint",
    addressee: "admin",
    strong: ["smiec", "smiet", "altan", "kontener", "gabaryt", "segregac"],
    words: ["odpad", "pojemnik", "wywoz", "wywiezi", "smrod", "smierdz"],
    demands: ["wywiezienie odpadów i uprzątnięcie miejsca ich gromadzenia", "podanie harmonogramu wywozu i sprzątania tego miejsca", "wyjaśnienie, dlaczego do tego doszło i co zapobiegnie powtórzeniu"],
    basis: [{ law: "czystosc", article: "5", unit: "ust. 1 pkt 1", claim: "właściciel nieruchomości wyposaża ją w pojemniki na odpady i utrzymuje pojemniki oraz miejsca gromadzenia odpadów w odpowiednim stanie sanitarnym i porządkowym, chyba że te obowiązki przejęła gmina", about: ["smiec", "odpad", "pojemnik", "altan", "wywoz", "wywiez", "uprzat"] }],
    search: "odpady komunalne altana śmietnikowa pojemniki wywóz",
  },
  {
    key: "playground",
    label: "Plac zabaw, ławki, mała architektura",
    category: "defect",
    addressee: "admin",
    strong: ["plac zabaw", "placu zabaw", "hustaw", "zjezdzaln", "piaskowni", "lawk", "trzepak"],
    words: ["dzieci", "zabaw"],
    demands: ["niezwłoczne wyłączenie uszkodzonego urządzenia z użytku i zabezpieczenie miejsca", "naprawę lub wymianę urządzenia i podanie jej terminu", "podanie daty i wyniku ostatniej kontroli urządzeń"],
    basis: [],
    search: "plac zabaw urządzenia ławki teren osiedla",
  },
  {
    key: "documents",
    label: "Kopie dokumentów, wgląd",
    category: "documents",
    addressee: "board",
    strong: ["wglad", "kopi", "odpis"],
    words: ["dokument", "uchwal", "protokol", "faktur", "umow", "sprawozdan", "plany "],
    demands: ["wydanie kopii następujących dokumentów: [wymień dokumenty i lata]", "podanie kosztu kopii i numeru rachunku przed ich sporządzeniem", "w razie odmowy pisemną odmowę z uzasadnieniem, osobno dla każdego dokumentu"],
    basis: [
      { law: "usm", article: "8¹", unit: "ust. 1", claim: "członek spółdzielni ma prawo do kopii uchwał i protokołów organów, protokołów lustracji, rocznych sprawozdań finansowych oraz faktur i umów z osobami trzecimi", about: ["kopi", "uchwal", "protok", "sprawozd", "faktur", "umow", "dokument", "plan"] },
      { law: "usm", article: "8¹", unit: "ust. 3", claim: "statut, regulaminy, uchwały, protokoły i sprawozdanie finansowe powinny być udostępnione na stronie internetowej spółdzielni", about: ["stron", "strefa", "internet", "regulamin"] },
      { law: "ps", article: "18", unit: "§ 3", claim: "odmowa wglądu do umów wymaga formy pisemnej", about: ["umow", "wglad", "odmow"] },
    ],
    search: "udostępnianie dokumentów członkom wniosek kopie",
  },
  {
    key: "funds",
    label: "Fundusz remontowy, koszty nieruchomości",
    category: "documents",
    addressee: "board",
    strong: ["fundusz", "saldo", "gzm"],
    words: ["remontow", "koszty nieruch", "plan gospod", "plan remont", "plany remont"],
    demands: ["przedstawienie rozliczenia wpływów i wydatków funduszu remontowego mojej nieruchomości za lata [podaj lata]", "przedstawienie przychodów i kosztów eksploatacji tej nieruchomości za ten sam okres", "podanie aktualnego salda funduszu remontowego nieruchomości"],
    basis: [
      { law: "usm", article: "4", unit: "ust. 4¹", claim: "zarząd prowadzi odrębnie dla każdej nieruchomości ewidencję i rozliczenie przychodów i kosztów oraz wpływów i wydatków funduszu remontowego", about: ["rozlicz", "fundusz", "saldo", "koszt", "przychod", "gzm"] },
      { law: "usm", article: "8¹", unit: "ust. 1", claim: "członek spółdzielni ma prawo do kopii uchwał, protokołów i rocznych sprawozdań finansowych", about: ["kopi", "uchwal", "protok", "sprawozd", "plan"] },
    ],
    search: "fundusz remontowy nieruchomość ewidencja rozliczenie",
  },
  {
    key: "fees",
    label: "Opłaty, podwyżka, rozliczenie mediów",
    category: "billing",
    addressee: "board",
    strong: ["podwyzk", "czynsz", "doplat", "nadplat", "wodomierz", "rozlicz", "kalkulac"],
    words: ["oplat", "licznik", "zaliczk"],
    demands: ["przedstawienie kalkulacji opłat i sposobu wyliczenia kwoty", "korektę rozliczenia, jeśli zawiera błąd", "wskazanie uchwały lub regulaminu, na których opiera się naliczenie"],
    basis: [
      { law: "usm", article: "4", unit: "ust. 6⁴", claim: "na żądanie członka lub właściciela lokalu spółdzielnia ma obowiązek przedstawić kalkulację wysokości opłat", about: ["kalkul", "oplat", "wylicz"] },
      { law: "usm", article: "4", unit: "ust. 7", claim: "o zmianie opłat trzeba zawiadomić co najmniej 3 miesiące naprzód na koniec miesiąca, a zmiana wymaga pisemnego uzasadnienia", about: ["podwyz", "zmian", "zawiad", "uzasadn"] },
    ],
    search: "opłaty rozliczenie reklamacja termin woda ciepło",
  },
  {
    key: "noise",
    label: "Hałas, uciążliwi sąsiedzi",
    category: "complaint",
    addressee: "board",
    strong: ["halas", "glosn", "cisz", "imprez", "drgani"],
    words: ["sasiad", "uciazliw", "muzyk"],
    demands: ["podjęcie działań wobec osoby naruszającej porządek domowy", "pisemną informację o podjętych krokach"],
    basis: [{ law: "kc", article: "144", claim: "właściciel nieruchomości powinien powstrzymywać się od działań, które zakłócałyby korzystanie z nieruchomości sąsiednich ponad przeciętną miarę" }],
    search: "cisza nocna hałas porządek domowy zakłócanie",
  },
  {
    key: "cleaning",
    label: "Porządek, zieleń, części wspólne",
    category: "complaint",
    addressee: "admin",
    strong: ["brud", "sprzat", "suszarn", "krzak", "trawn", "kosz ", "kosza ", "kosze "],
    words: ["czystos", "zielen", "drzew", "traw", "piwnic", "klatk", "ogrodz", "roslin"],
    demands: ["usunięcie zgłoszonych nieprawidłowości", "podanie terminu i osoby odpowiedzialnej"],
    basis: [],
    search: "czystość porządek klatki schodowe tereny zielone obowiązki administracji",
  },
  {
    key: "heating",
    label: "Ogrzewanie, ciepła woda",
    category: "defect",
    addressee: "board",
    strong: ["ogrzew", "grzejnik", "kaloryf", "ciepl", "zimn", "stopni "],
    words: ["temperatur", "wezel"],
    demands: ["przywrócenie ogrzewania lub ciepłej wody i podanie terminu naprawy", "pomiar temperatury w lokalu lub wody w kranie z moim udziałem i przekazanie mi wyniku", "wyjaśnienie przyczyny i obniżenie opłat za czas przerwy, jeśli wynika to z regulaminu"],
    narrow: [
      { words: ["ogrzew", "grzejnik", "kaloryf", "temperatur", "stopni "], demands: ["przywrócenie ogrzewania i podanie terminu naprawy", "pomiar temperatury w lokalu z moim udziałem i przekazanie mi wyniku", "wyjaśnienie przyczyny i obniżenie opłat za czas przerwy, jeśli wynika to z regulaminu"] },
      { words: ["wod", "kran", "kranu", "prysznic"], demands: ["przywrócenie ciepłej wody i podanie terminu naprawy", "pomiar temperatury wody w kranie z moim udziałem i przekazanie mi wyniku", "wyjaśnienie przyczyny i obniżenie opłat za czas przerwy, jeśli wynika to z regulaminu"] },
    ],
    basis: [SAFE, CONDITION],
    search: "ogrzewanie ciepła woda temperatura przerwa bonifikata",
  },
  {
    key: "pavement",
    label: "Chodniki, odśnieżanie, śliskość",
    category: "defect",
    addressee: "admin",
    strong: ["chodnik", "odsniez", "slisk", "oblodz", "snieg", "lod ", "nawierzchn"],
    words: ["dziur", "przewroc", "posliz", "schod", "jezdni"],
    demands: ["niezwłoczne zabezpieczenie i uprzątnięcie albo naprawę wskazanego miejsca", "podanie, kto odpowiada za to miejsce i jak często jest sprawdzane", "podanie ubezpieczyciela i numeru polisy, jeśli doszło do szkody"],
    basis: [
      SAFE,
      { law: "czystosc", article: "5", unit: "ust. 1 pkt 4", claim: "właściciel lub zarządca nieruchomości zapewnia uprzątnięcie błota, śniegu i lodu z drogi dla pieszych położonej wzdłuż nieruchomości", about: ["snieg", "lod", "slisk", "chodnik", "uprzat"] },
      { law: "kc", article: "415", claim: "kto z winy swej wyrządził drugiemu szkodę, obowiązany jest do jej naprawienia", optional: true },
    ],
    search: "chodnik odśnieżanie śnieg teren nieruchomości",
  },
  {
    key: "pests",
    label: "Szkodniki: gryzonie, insekty",
    category: "defect",
    addressee: "board",
    strong: ["szczur", "mysz", "gryzon", "karaluch", "prusak", "pluskw", "insekt", "szkodnik", "deratyz", "dezynsek"],
    words: ["robak", "golebi"],
    demands: ["przeprowadzenie deratyzacji lub dezynsekcji i podanie jej terminu", "usunięcie przyczyny, w tym zabezpieczenie otworów i miejsc składowania odpadów", "informację o dacie i wykonawcy ostatniego zabiegu"],
    basis: [{ law: "zakazne", article: "22", unit: "ust. 1", claim: "właściciel, posiadacz lub zarządzający nieruchomością ma obowiązek utrzymywać ją w należytym stanie higieniczno-sanitarnym, w szczególności zwalczać gryzonie, insekty i szkodniki", about: ["deratyz", "dezynsek", "szczur", "insekt", "zabieg"] }],
    search: "deratyzacja dezynsekcja piwnice czystość",
    outside: { name: "Powiatowa Stacja Sanitarno-Epidemiologiczna", when: "gdy szkodniki zagrażają zdrowiu, a spółdzielnia nie reaguje" },
  },
  {
    key: "consent",
    label: "Zgoda na montaż lub przeróbkę",
    category: "membership",
    addressee: "board",
    strong: ["klimatyz", "montaz", "przerobk", "przebudow", "zabudow", "markiz", "anten", "fotowolt", "zgoda na", "zgody na", "zgode na"],
    words: ["zgod", "pozwoleni", "siatk"],
    demands: ["wydanie zgody na opisane prace", "w razie odmowy wskazanie przepisu regulaminu i przyczyn technicznych odmowy", "podanie warunków, po których spełnieniu zgoda będzie możliwa"],
    basis: [],
    search: "zgoda Spółdzielni montaż przeróbki urządzeń klimatyzator balkon",
  },
  {
    key: "ownership",
    label: "Przekształcenie lub wykup lokalu",
    category: "membership",
    addressee: "board",
    strong: ["przeksztalc", "odrebn", "wykup", "przeniesieni", "ksieg"],
    words: ["wlasnosc", "notari", "lokatorsk", "wlasnosciow"],
    demands: ["zawarcie umowy przeniesienia własności lokalu", "podanie na piśmie kwot do spłaty wraz z wyliczeniem", "wskazanie terminu podpisania aktu notarialnego"],
    basis: [
      { law: "usm", article: "17¹⁴", unit: "ust. 1", claim: "przy spółdzielczym własnościowym prawie do lokalu spółdzielnia ma obowiązek na pisemne żądanie zawrzeć umowę przeniesienia własności po dokonaniu wskazanych spłat", optional: true },
      { law: "usm", article: "12", unit: "ust. 1", claim: "przy spółdzielczym lokatorskim prawie do lokalu spółdzielnia ma obowiązek na pisemne żądanie członka zawrzeć umowę przeniesienia własności po dokonaniu wskazanych spłat", optional: true },
    ],
    search: "przeniesienie własności lokalu odrębna własność wniosek",
  },
  {
    key: "accessibility",
    label: "Dostępność: schody, podjazd, wózek",
    category: "other",
    addressee: "board",
    strong: ["niepelnospraw", "pochyln", "podjazd", "dostepnosc", "inwalid", "wozku inwal", "platforma dla"],
    words: ["wozk", "wozek", "schod", "prog ", "progu ", "porecz", "senior", "barier"],
    demands: [
      "usunięcie opisanej bariery albo wskazanie rozwiązania zastępczego i terminu jego wykonania",
      "sprawdzenie, czy na te prace można uzyskać dofinansowanie, i przekazanie mi wyniku",
      "w razie odmowy pisemne uzasadnienie z przyczynami technicznymi lub finansowymi",
    ],
    basis: [
      {
        law: "pb",
        article: "5",
        unit: "ust. 2",
        claim: "budynek trzeba utrzymywać tak, by nadmiernie nie pogarszać jego właściwości użytkowych, w szczególności związanych z wymaganiami z ust. 1 pkt 1–7, a wśród nich są niezbędne warunki do korzystania z budynku wielorodzinnego przez osoby niepełnosprawne, w tym starsze",
        about: ["barier", "pochyl", "podjazd", "dostep"],
      },
    ],
    search: "osoby niepełnosprawne pochylnia podjazd dostępność schody",
    note: "Ustawa o zapewnianiu dostępności nakłada obowiązki na podmioty publiczne, a spółdzielnia co do zasady nim nie jest. Cerber nie powołuje się więc na nią. Pismo opiera się na potrzebie mieszkańca i stanie budynku.",
  },
  {
    key: "resolution",
    label: "Uchwała: kopia, wyjaśnienie, zaskarżenie",
    category: "membership",
    addressee: "board",
    strong: ["zaskarz", "uchyleni", "uchylic", "niewazn", "walne ", "walnego", "walnym"],
    words: ["uchwal", "zebrani", "glosowan"],
    demands: [
      "wydanie kopii uchwały oraz protokołu zebrania, na którym ją podjęto",
      "podanie, kiedy i jak zawiadomiono członków o zebraniu i porządku obrad",
      "wskazanie postanowienia statutu lub przepisu, na którym opiera się uchwała",
    ],
    basis: [
      { law: "usm", article: "8¹", unit: "ust. 1", claim: "członek spółdzielni ma prawo do kopii uchwał i protokołów organów", about: ["kopi", "uchwal", "protok"] },
      { law: "ps", article: "42", unit: "§ 2", claim: "uchwała sprzeczna z ustawą jest nieważna", optional: true },
      { law: "ps", article: "42", unit: "§ 3", claim: "uchwała sprzeczna ze statutem lub dobrymi obyczajami, godząca w interesy spółdzielni albo mająca na celu pokrzywdzenie członka może być zaskarżona do sądu", optional: true },
    ],
    search: "walne zgromadzenie uchwały zawiadomienie porządek obrad zaskarżenie",
    note: "Na pozew o uchylenie uchwały Walnego Zgromadzenia jest co do zasady sześć tygodni od dnia zebrania (art. 42 § 6 ustawy Prawo spółdzielcze). Pismo do spółdzielni tego terminu nie zatrzymuje. Po zapisaniu sprawy ustaw go w panelu „Zaskarżenie uchwały”.",
  },
  {
    key: "other",
    label: "Inna sprawa",
    category: "other",
    addressee: "board",
    strong: [],
    words: [],
    demands: ["[napisz, czego żądasz]"],
    basis: [],
    search: "",
  },
];

export const topicByKey = (key?: string) => TOPICS.find((t) => t.key === key);

const flat = (s: string) => ` ${fold(s).replace(/[^a-z0-9]+/g, " ")} `;
const has = (text: string, word: string) => text.includes(` ${word}`);

/** The topic the words point to; the title says more than the description. "other" when nothing does. */
export function guessTopic(title: string, description = ""): Topic {
  const [head, rest] = [flat(title), flat(description)];
  let best = topicByKey("other")!;
  let top = 0;
  for (const x of TOPICS) {
    const n = [...x.strong.map((w) => [w, 3] as const), ...x.words.map((w) => [w, 1] as const)].reduce((sum, [w, k]) => sum + (has(head, w) ? 2 * k : has(rest, w) ? k : 0), 0);
    if (n > top) [best, top] = [x, n];
  }
  return best;
}

/** What to ask for: only for the side of the topic the words name, or everything when they name both or neither. */
export function demandsFor(topic: Topic, title: string, description = ""): string[] {
  const t = flat(`${title} ${description}`);
  const named = (topic.narrow ?? []).filter((x) => x.words.some((w) => has(t, w)));
  return named.length === 1 ? named[0].demands : topic.demands;
}

const DANGER = ["iskrz", "zwarci", "porazen", "przepal", "zwegl", "czad", "zerwan", "urwan", "zwisa", "odpad", "spada ", "spadaj", "spadl", "spadn", "osuw", "runa", "runi", "grozi", "zagraz", "niebezpiecz", "zawal", "pozar", "dym ", "dymi ", "ulatnia"];
/** Waste is also "odpady": there the word is no danger. */
const NOT_FALLING = ["vehicle", "waste"];
const BROKEN_GLASS = /\b(?:rozbi|stlucz|wybi[tjl]|potlucz)\w* (?:\w+ ){0,3}(?:szyb(?:a|e|y|ie|ami|ach) |szkl|okn)|\b(?:szyb(?:a|e|y|ie|ami|ach) |szkl\w* |okn\w* )(?:\w+ ){0,3}(?:rozbi|stlucz|wybi[tjl]|potlucz)|odlamk\w* szkl/;
/** Degrees in a flat that are a danger to health, not only a nuisance. */
const COLD = 16;

function tooCold(topic: Topic, text: string): boolean {
  if (topic.key !== "heating") return false;
  const degrees = [...fold(text).matchAll(/(-?\d{1,2})(?:[.,]\d+)?\s*(?:°|stopni|st\.|c\b)/g)].map((m) => Number(m[1]));
  return degrees.some((n) => n <= COLD) && !/\bwod\w*/.test(fold(text));
}

/** A danger to people or property: by the topic, or by the words. */
export function guessUrgent(topic: Topic, title: string, description = ""): boolean {
  const t = flat(`${title} ${description}`);
  if (DANGER.some((w) => has(t, w) && !(w === "odpad" && NOT_FALLING.includes(topic.key))) || BROKEN_GLASS.test(t) || tooCold(topic, `${title} ${description}`)) return true;
  return !!topic.urgent && !(topic.mild?.some((w) => has(t, w)) ?? false);
}

export interface Support {
  /** "art. 62 ust. 1 pkt 2 ustawy Prawo budowlane" */
  cite: string;
  claim: string;
  /** The provision itself, from the database. */
  text: string;
  optional?: boolean;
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
    if (text) support.push({ cite: provisionCite(p), claim: p.claim, text, ...(p.optional ? { optional: true } : {}) });
    else missing.add(p.law);
  }
  return { support, missing: [...missing] };
}

/** A paragraph far behind the best one only shares a common word with the problem. */
const CLOSE_TO_BEST = 0.35;

/**
 * Paragraphs of the cooperative's own rules about this very problem: its words first, then the topic's. One of them
 * must name the topic (a "strong" word) or share two telling words with the problem; otherwise there is no such paragraph.
 */
export function ownRules(rules: RulesDoc[], topic: Topic, text: string, limit = 6): Support[] {
  const docs = rules.filter((r) => r.kind !== "law");
  const score = new Map<string, { s: Support; n: number }>();
  const add = (query: string, k: number) => {
    for (const h of searchRules(docs, query, 40)) {
      if (!/^(§|art)/i.test(h.ref)) continue;
      const cite = `${h.docTitle} ${h.ref}`;
      const x = score.get(cite) ?? { s: { cite, claim: "", text: h.text }, n: 0 };
      x.n += h.score * k;
      score.set(cite, x);
    }
  };
  add(text, 1);
  add(topic.search, 0.6);
  const telling = new Map(searchRules(docs, text, 40).map((h) => [`${h.docTitle} ${h.ref}`, h.telling]));
  const named = (s: Support) => {
    const t = flat(s.text);
    return topic.strong.some((w) => has(t, w)) || (telling.get(s.cite) ?? 0) >= 2;
  };
  const found = [...score.values()].filter((x) => named(x.s)).sort((a, b) => b.n - a.n);
  return found.filter((x) => x.n >= found[0].n * CLOSE_TO_BEST).slice(0, limit).map((x) => x.s);
}

/** How much of a point's telling words a paragraph must contain to be about it. */
const SPEAKS_TO_POINT = 0.6;

/**
 * Rules that speak to one point of a letter: provisions of the topic, then the cooperative's own. A paragraph that
 * shares only a passing word with the point is left out: no rule is better than a wrong one.
 */
export function pointSupport(rules: RulesDoc[], topic: Topic, point: string): Support[] {
  const t = flat(point);
  const law = topic.basis.filter((p) => p.about?.some((w) => has(t, w))).flatMap((p) => {
    const text = provisionText(p, rules);
    return text ? [{ cite: provisionCite(p), claim: p.claim, text }] : [];
  });
  const own = searchRules(rules.filter((r) => r.kind !== "law"), point, 6).filter((h) => /^(§|art)/i.test(h.ref) && h.telling >= Math.min(2, h.subject) && h.coverage >= SPEAKS_TO_POINT).slice(0, 2);
  return [...law, ...own.map((h) => ({ cite: `${h.docTitle} ${h.ref}`, claim: "", text: h.text }))];
}
