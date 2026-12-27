/** Cerber's data model. Everything lives in one JSON file (see lib/server/db.ts). Dates are "YYYY-MM-DD". */

export type Stage = "draft" | "waiting" | "answered" | "escalated" | "closed";

export const STAGE_LABEL: Record<Stage, string> = {
  draft: "Szkic",
  waiting: "Czeka na odpowiedź",
  answered: "Odpowiedź",
  escalated: "Eskalacja",
  closed: "Zamknięta",
};

export const STAGES = Object.keys(STAGE_LABEL) as Stage[];

export type Outcome = "resolved" | "partly" | "refused" | "withdrawn";

export const OUTCOME_LABEL: Record<Outcome, string> = {
  resolved: "załatwiona",
  partly: "załatwiona częściowo",
  refused: "odmowa",
  withdrawn: "wycofana",
};

export type Category = "defect" | "billing" | "documents" | "complaint" | "membership" | "other";

export const CATEGORY_LABEL: Record<Category, string> = {
  defect: "Usterka / remont",
  billing: "Opłaty i rozliczenia",
  documents: "Wgląd / kopie dokumentów",
  complaint: "Skarga / reklamacja",
  membership: "Członkostwo / lokal",
  other: "Inne",
};

export const CATEGORIES = Object.keys(CATEGORY_LABEL) as Category[];

export type EventKind =
  | "submitted" // my letter starting the case
  | "reminder" // ponaglenie
  | "appeal" // odwołanie (Rada Nadzorcza, Walne, lustracja…)
  | "letter" // any other letter from me
  | "response" // a letter from the cooperative
  | "call"
  | "visit"
  | "inspection"
  | "note";

export const EVENT_LABEL: Record<EventKind, string> = {
  submitted: "Zgłoszenie",
  reminder: "Ponaglenie",
  appeal: "Odwołanie",
  letter: "Pismo ode mnie",
  response: "Odpowiedź spółdzielni",
  call: "Telefon",
  visit: "Wizyta / rozmowa",
  inspection: "Oględziny / prace",
  note: "Notatka",
};

export const EVENT_ICON: Record<EventKind, string> = {
  submitted: "📤",
  reminder: "⏰",
  appeal: "⚖️",
  letter: "✉️",
  response: "📥",
  call: "📞",
  visit: "🗣️",
  inspection: "🔧",
  note: "📝",
};

export const EVENT_KINDS = Object.keys(EVENT_LABEL) as EventKind[];

/** Letters I send that the cooperative has to answer. */
export const OUTGOING_KINDS: EventKind[] = ["submitted", "reminder", "appeal", "letter"];

/** Who a letter is addressed to. The first four are the ladder inside the cooperative; "external" is an outside body. */
export type Addressee = "admin" | "board" | "council" | "assembly" | "external";

export const ADDRESSEE_LABEL: Record<Addressee, string> = {
  admin: "Administracja osiedla",
  board: "Zarząd",
  council: "Rada Nadzorcza",
  assembly: "Walne Zgromadzenie",
  external: "organ zewnętrzny",
};

export const ADDRESSEES = Object.keys(ADDRESSEE_LABEL) as Addressee[];

export type Method = "in_person" | "registered" | "email" | "epuap" | "mailbox" | "other";

export const METHOD_LABEL: Record<Method, string> = {
  in_person: "osobiście (pieczątka na kopii)",
  registered: "list polecony",
  email: "e-mail",
  epuap: "ePUAP",
  mailbox: "skrzynka podawcza",
  other: "inaczej",
};

export interface FileRef {
  id: string;
  name: string;
  mime: string;
  size: number;
  /** Pages, for a PDF. */
  pages?: number;
}

/** Why a point is not settled. Without it a letter says only that the point is still open. */
export type Gap = "skipped" | "refused" | "undone";

export const GAP_LABEL: Record<Gap, string> = {
  skipped: "pominięty w piśmie",
  refused: "odmowa",
  undone: "odpowiedź bez wykonania lub terminu",
};

/** What the cooperative says instead of settling a matter (lib/excuses.ts). */
export type ExcuseKey = "no_money" | "in_progress" | "use_form" | "gdpr" | "admin_signed" | "not_ours" | "no_fault_found";

export interface AnalysisPoint {
  point: string;
  answered: "yes" | "partly" | "no";
  gap?: Gap;
  /** For me; never goes into a letter. */
  note?: string;
  /** A paragraph ready for my next letter. */
  reply?: string;
  /** The rule behind it, as cited in the letter: "art. 8¹ ust. 1 ustawy o spółdzielniach mieszkaniowych". */
  basis?: string;
}

export type Decision = "granted" | "partly" | "refused" | "none";

export const DECISION_LABEL: Record<Decision, string> = {
  granted: "uwzględnia żądanie",
  partly: "uwzględnia częściowo",
  refused: "odmowa",
  none: "bez rozstrzygnięcia",
};

export interface Analysis {
  at: string;
  /** Whose reading this is; without it Claude's. */
  by?: "user";
  summary: string;
  /** Points of my letter and whether the reply answers them. */
  points?: AnalysisPoint[];
  /** What the letter decides about my request. A refusal by an organ starts my time to appeal. */
  decision?: Decision;
  /** Problems: rules quoted wrongly, missing legal instruction, contradictions… each with its source. */
  issues?: { text: string; source?: string }[];
  /** The form of the reply: who signed it, whether it gives reasons and says how to appeal. */
  formal?: Formal;
  /** Arguments of the cooperative worth answering in the next letter. */
  excuses?: ExcuseKey[];
  nextStep?: string;
}

/** Who signs a letter of the cooperative. Only its organs (Zarząd, Rada Nadzorcza) decide on a case. */
export type Signer = "board" | "admin" | "council" | "other";

export const SIGNER_LABEL: Record<Signer, string> = {
  board: "Zarząd",
  admin: "administracja osiedla / biuro",
  council: "Rada Nadzorcza",
  other: "inna osoba lub komórka",
};

export interface Formal {
  signer?: Signer;
  /** As written under the letter: "Kierownik Administracji Osiedla …". */
  signedBy?: string;
  /** Says how and to whom to appeal (pouczenie). */
  appealInstruction?: boolean;
  /** Gives reasons for a refusal (uzasadnienie). */
  justification?: boolean;
}

export interface CaseEvent {
  id: string;
  /** For my letters: filed or delivered (deadlines count from it); for replies: received. */
  date: string;
  kind: EventKind;
  title: string;
  description?: string;
  method?: Method;
  /** Reference number on a letter (sygnatura, L.dz.). */
  reference?: string;
  /** The date written on the letter, when it is not `date` ("pismo z 11.09", received 17.09). */
  letterDate?: string;
  /** For my letters: the date the cooperative gives it (its registration), when it is not mine. */
  registeredDate?: string;
  /** `date` is not certain, e.g. the letter is missing and the date comes from the reply to it. */
  dateApprox?: boolean;
  /** Who sent my letter (a person from Db.people). */
  senderId?: string;
  /** The same letter in other cases: their events share this id, the files and the details. */
  linkId?: string;
  files: FileRef[];
  analysis?: Analysis;
  /** My letter sent from this draft (its full text). */
  draftId?: string;
  /** Who my letter is addressed to. */
  addressee?: Addressee;
  /** Organs of the cooperative that got a copy of my letter. Only the addressee's time to answer runs. */
  cc?: Addressee[];
  /** The outside body my letter goes to, or the reply comes from ("Wydział Środowiska UM"). Not the cooperative. */
  authority?: string;
  /** An incomplete reply I decided to leave as it is (waiting for a promise, not worth another letter). */
  accepted?: boolean;
  /** I have proof that my letter was delivered, kept outside Cerber. */
  proof?: boolean;
}

export type Party = "coop" | "me";

export type DeadlineBasis = "rules" | "law" | "letter" | "manual";

export const BASIS_LABEL: Record<DeadlineBasis, string> = {
  rules: "regulamin / statut",
  law: "ustawa",
  letter: "z pisma",
  manual: "ustawiony ręcznie",
};

export interface Deadline {
  id: string;
  /** Who has to act: the cooperative (answer, commitment) or me (appeal…). */
  party: Party;
  /** "reply": the cooperative must answer a letter of mine – met by its next reply. "task": anything else. */
  type: "reply" | "task";
  label: string;
  due: string;
  basis: DeadlineBasis;
  /** "Statut § 31 ust. 2", "pismo z 20.10.2026". */
  source?: string;
  /** The event that started it (my letter, or the reply with a commitment). */
  fromEventId?: string;
  /** Met on this date (the reply arrived, the work was done, I sent the appeal). */
  doneAt?: string;
  doneEventId?: string;
  /** Not relevant any more (e.g. I decided not to appeal). */
  dropped?: boolean;
  /** How `due` was counted from the event; when its date is corrected, the deadline moves with it. */
  count?: Count;
  /** The outside body that has to answer; undefined: the cooperative. */
  authority?: string;
  /** My time to appeal: met by the next letter of kind "appeal". */
  appeal?: boolean;
  /** The due date for which Cerber has prepared a letter: done once, also when I deleted that draft. */
  prepared?: string;
  /** Earlier dates of the same promise, oldest first – each time it was moved. */
  history?: DeadlineMove[];
}

/** Calendar months first, then days. */
export interface Count {
  months?: number;
  days: number;
}

export interface DeadlineMove {
  /** The date promised before. */
  due: string;
  /** When it was replaced by a later one. */
  movedOn: string;
  /** Where the earlier date came from ("pismo z 01.07.2022"). */
  source?: string;
}

export interface Draft {
  id: string;
  at: string;
  title: string;
  /** "{data}" stands for the date of printing or sending. */
  body: string;
  editedAt?: string;
  /** What it becomes on the timeline, and for whom – filled in when it is marked as sent. */
  kind?: EventKind;
  addressee?: Addressee;
  /** Organs of the cooperative to get a copy; the letter's last line names them. */
  cc?: Addressee[];
  authority?: string;
  senderId?: string;
  /** To go with the letter (photos of the problem). */
  files?: FileRef[];
  /** Days I give for the answer in this letter: its deadline once it is sent. */
  replyDays?: number;
  /** A deadline of mine that sending this letter meets. */
  meets?: string;
  /** Other cases this letter is about: once sent, it goes on their timelines too. */
  also?: number[];
  /** A letter neighbours support too: who ("name, address"), as known so far. They sign a printed sheet. */
  group?: string[];
  /** Prepared by Cerber when this deadline of the cooperative passed. */
  auto?: string;
  /** A demand for payment: the receipts go with it. */
  claim?: boolean;
  /** Sent on this date: the letter is the event sentEventId on the timeline. */
  sentAt?: string;
  sentEventId?: string;
}

/** Something noticed again and again: the temperature in the flat, noise, a lift out of order. */
export interface Observation {
  id: string;
  date: string;
  /** "22:30" */
  time?: string;
  what: string;
  /** "15,5 °C", "3 godziny" */
  value?: string;
  note?: string;
}

export type CostKind = "cost" | "damage" | "paid";

export const COST_LABEL: Record<CostKind, string> = { cost: "koszt", damage: "szkoda", paid: "zwrócono" };

/** Money in a case: what I spent, what was damaged, what came back. */
export interface Cost {
  id: string;
  date: string;
  kind: CostKind;
  label: string;
  /** In grosze. */
  amount: number;
  /** The receipt or the estimate. */
  file?: FileRef;
}

export interface Case {
  id: number;
  title: string;
  category: Category;
  description?: string;
  stage: Stage;
  /** A danger to people or property. False: the user said it is not; undefined: nobody decided. */
  urgent?: boolean;
  /** The kind of problem picked in the new-case form (lib/topics.ts). */
  topic?: string;
  outcome?: Outcome;
  createdAt: string;
  updatedAt: string;
  events: CaseEvent[];
  deadlines: Deadline[];
  drafts: Draft[];
  observations?: Observation[];
  costs?: Cost[];
  /** A reply that came after the case was closed (event id), until the user decides whether to reopen it. */
  lateReply?: string;
  /** Cases about the same thing, both ways. */
  related?: number[];
  /** Example data (Demo button); removed together by "Usuń demo". */
  demo?: boolean;
}

export type PersonRole = "member" | "proxy" | "other";

export const ROLE_LABEL: Record<PersonRole, string> = {
  member: "członek spółdzielni",
  proxy: "pełnomocnik",
  other: "inna osoba",
};

/** Who writes to the cooperative: some requests (documents, appeals) only a member may make. */
export interface Person {
  id: string;
  name: string;
  role: PersonRole;
  /** For a proxy: the member (person id) and what the power of attorney covers. */
  proxyFor?: string;
  proxyScope?: string;
  /** Address and contact, as printed in the heading of a letter. */
  address?: string;
  note?: string;
  demo?: boolean;
}

export type RulesKind = "statute" | "rules" | "law" | "other";

export const RULES_KIND_LABEL: Record<RulesKind, string> = {
  statute: "Statut",
  rules: "Regulamin",
  law: "Ustawa",
  other: "Inny dokument",
};

export interface RulesSection {
  /** "§ 12", "Art. 8¹", or "1" when the text has no paragraphs. */
  ref: string;
  text: string;
}

export interface RulesDoc {
  id: string;
  title: string;
  kind: RulesKind;
  /** In force from; an older version stays for cases judged by it. */
  validFrom?: string;
  /** Replaced by a newer version (its id). */
  supersededBy?: string;
  importedAt: string;
  file?: FileRef;
  sections: RulesSection[];
  /** An act downloaded from the Sejm's API. */
  law?: LawInfo;
  demo?: boolean;
}

export interface LawInfo {
  /** The act itself: "DU/2001/27". */
  act: string;
  /** The consolidated text these sections come from: "DU/2026/889", announced on `date`. */
  text: string;
  date: string;
  /** Only chosen articles are stored, not the whole act. */
  partial?: boolean;
  /** Acts amending it that take effect after the consolidated text: the wording may have changed. */
  amendedBy?: { act: string; date: string }[];
  checkedAt: string;
}

/** "Rules say the cooperative answers a defect report within 14 days" – used to fill in new deadlines. */
export interface DeadlineRule {
  category: Category;
  days: number;
  source: string;
  demo?: boolean;
}

/** What the statute says about an organ: how long it has to answer me, and how long I have to appeal from its decision. */
export interface OrganRule {
  organ: Organ;
  reply?: Count & { source: string };
  appeal?: Count & { source: string };
  demo?: boolean;
}

export type Organ = "board" | "council" | "assembly";

/** Formal requirements for letters of one category, from the rules. */
export interface FilingRule {
  category: Category;
  memberOnly?: boolean;
  /** "wzór z Załącznika nr 1". */
  form?: string;
  /** The text of that form, with {fields} to fill in (lib/template.ts). */
  template?: string;
  source: string;
}

/** The cooperative, for the heading of letters. */
export interface Coop {
  name: string;
  address?: string;
  /** "Administracja Osiedla …", when letters go there. */
  adminName?: string;
  adminAddress?: string;
  /** Where letters go by e-mail. */
  email?: string;
  adminEmail?: string;
  /** The city written beside the date. */
  city?: string;
  demo?: boolean;
}

/** Something that came in and is not in any case yet: an e-mail, a scan, photos of a problem with a sentence about it. */
export interface InboxItem {
  id: string;
  at: string;
  /** Dropped in the app, or left in the watched folder. */
  via: "drop" | "folder";
  kind: "mail" | "scan" | "photo";
  files: FileRef[];
  /** The user's own words about it. */
  note?: string;
  subject?: string;
  from?: string;
  fromEmail?: string;
  toEmails?: string[];
  /** The day the e-mail was sent. */
  date?: string;
  /** Read from the letter itself; to be checked by the user. */
  letterDate?: string;
  reference?: string;
  /** The beginning of the text, to find the case by. */
  text?: string;
}

/** Something deleted, with what it takes to put it back exactly where it was. Its files stay on disk until it leaves the trash. */
export interface TrashItem {
  id: string;
  at: string;
  label: string;
  kind: "case" | "event" | "draft" | "file" | "inbox" | "observation" | "cost";
  /** The case it was in. */
  caseId?: number;
  demo?: boolean;
  case?: Case;
  /** Drafts in other cases that were also about the deleted case. */
  also?: { caseId: number; draftId: string }[];
  event?: CaseEvent;
  /** Deadlines the event started, and those it met. */
  deadlines?: Deadline[];
  met?: { id: string; doneAt: string }[];
  /** Drafts sent as the event. */
  sent?: { id: string; sentAt: string }[];
  lateReply?: boolean;
  draft?: Draft;
  /** The events the file was in, or those sent from the draft. */
  events?: { caseId: number; eventId: string }[];
  file?: FileRef;
  /** The draft the file was attached to; without it the file was in `events`. */
  draftId?: string;
  inbox?: InboxItem;
  observation?: Observation;
  cost?: Cost;
}

export interface Db {
  version: number;
  updatedAt: string;
  nextCaseId: number;
  cases: Case[];
  rules: RulesDoc[];
  deadlineRules: DeadlineRule[];
  people: Person[];
  organRules: OrganRule[];
  filingRules: FilingRule[];
  inbox: InboxItem[];
  trash: TrashItem[];
  coop?: Coop;
}

export function emptyDb(): Db {
  return { version: 1, updatedAt: new Date(0).toISOString(), nextCaseId: 1, cases: [], rules: [], deadlineRules: [], people: [], organRules: [], filingRules: [], inbox: [], trash: [] };
}
