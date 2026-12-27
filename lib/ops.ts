/**
 * Every change to the data, as plain functions on the Db object. The web app and the MCP server both
 * run them inside db.mutate(), so the rules (a reply meets the open reply deadlines, a letter starts
 * one…) are the same whichever side makes the change.
 */
import { nanoid } from "nanoid";
import { addDays, deadlineFrom, formatDate, formatLong, isValidDate, today } from "./dates";
import { OpError } from "./errors";
import { filingRule, replyRule } from "./filing";
import { inboxEvent, inboxMatches, inboxTitle } from "./inbox";
import { ccFor, fillBlanks, replyLetter, withCc, withGroup, type LetterVariant } from "./letters";
import { nextStep } from "./nextStep";
import { SUIT_SOURCE } from "./records";
import { canonRef, splitSections } from "./rules";
import { scopedDb } from "./scope";
import { caseStatus } from "./status";
import { TEMPLATE_FIELDS, unknownFields } from "./template";
import {
  CATEGORIES,
  COST_LABEL,
  EVENT_KINDS,
  OUTGOING_KINDS,
  type Addressee,
  type Analysis,
  type Case,
  type CaseEvent,
  type Category,
  type Coop,
  type Cost,
  type Count,
  type Db,
  type Deadline,
  type DeadlineBasis,
  type DeadlineMove,
  type Decision,
  type Draft,
  type EventKind,
  type FileRef,
  type FilingRule,
  type Gap,
  type LawInfo,
  type Method,
  type Observation,
  type Organ,
  type OrganRule,
  type Outcome,
  type Party,
  type Person,
  type PersonRole,
  type RulesDoc,
  type InboxItem,
  type RulesKind,
  type RulesSection,
  type Signer,
  type Stage,
  type TrashItem,
} from "./types";

export { OpError };

const now = () => new Date().toISOString();

function checkDate(s: string, what: string) {
  if (!isValidDate(s)) throw new OpError(`${what}: nieprawidłowa data "${s}" (RRRR-MM-DD).`);
  if (s < "1950-01-01" || s > "2100-12-31") throw new OpError(`${what}: ${formatDate(s)} to zapewne pomyłka w roku.`);
}

/** Things that can be arranged ahead: everything else on the timeline has already happened. */
const PLANNABLE: EventKind[] = ["visit", "inspection", "note"];

/** A mistyped year would hide a deadline for decades, so a date that cannot be true is refused. */
function checkEventDates(kind: EventKind, e: { date: string; letterDate?: string | null; registeredDate?: string | null }) {
  const now = today();
  checkDate(e.date, "Data zdarzenia");
  if (e.date > now && !PLANNABLE.includes(kind)) throw new OpError(`Data zdarzenia: ${formatDate(e.date)} jeszcze nie nadeszła.`);
  if (e.date > addDays(now, 366)) throw new OpError(`Data zdarzenia: ${formatDate(e.date)} to ponad rok od dziś. Sprawdź rok.`);
  if (e.letterDate) {
    checkDate(e.letterDate, "Data na piśmie");
    if (e.letterDate > e.date) throw new OpError(`Data na piśmie (${formatDate(e.letterDate)}) nie może być późniejsza niż ${kind === "response" ? "data otrzymania" : "data pisma"} (${formatDate(e.date)}).`);
  }
  if (e.registeredDate) {
    checkDate(e.registeredDate, "Data rejestracji");
    if (e.registeredDate > now) throw new OpError(`Data rejestracji: ${formatDate(e.registeredDate)} jeszcze nie nadeszła.`);
  }
}

export function getCase(db: Db, id: number): Case {
  const c = db.cases.find((x) => x.id === id);
  if (!c) throw new OpError(`Nie ma sprawy #${id}.`, 404);
  return c;
}

export function getEvent(c: Case, eventId: string): CaseEvent {
  const e = c.events.find((x) => x.id === eventId);
  if (!e) throw new OpError(`Sprawa #${c.id} nie ma zdarzenia ${eventId}.`, 404);
  return e;
}

function touch(db: Db, c?: Case) {
  const t = now();
  if (c) c.updatedAt = t;
  db.updatedAt = t;
}

function sortEvents(c: Case) {
  c.events.sort((a, b) => a.date.localeCompare(b.date));
}

export interface CaseInput {
  title: string;
  category: Category;
  description?: string;
  urgent?: boolean;
  topic?: string;
}

export function createCase(db: Db, input: CaseInput): Case {
  if (!input.title?.trim()) throw new OpError("Sprawa musi mieć tytuł.");
  if (!CATEGORIES.includes(input.category)) throw new OpError("Wybierz rodzaj sprawy.");
  const t = now();
  const c: Case = {
    id: db.nextCaseId++,
    title: input.title.trim(),
    category: input.category,
    description: input.description?.trim() || undefined,
    stage: "draft",
    urgent: input.urgent,
    topic: input.topic || undefined,
    createdAt: t,
    updatedAt: t,
    events: [],
    deadlines: [],
    drafts: [],
  };
  db.cases.push(c);
  touch(db, c);
  return c;
}

export interface CasePatch {
  title?: string;
  category?: Category;
  description?: string;
  stage?: Stage;
  outcome?: Outcome | null;
  urgent?: boolean;
  topic?: string;
}

export function updateCase(db: Db, id: number, patch: CasePatch): Case {
  const c = getCase(db, id);
  if (patch.title !== undefined) {
    if (!patch.title.trim()) throw new OpError("Sprawa musi mieć tytuł.");
    c.title = patch.title.trim();
  }
  if (patch.category !== undefined) c.category = patch.category;
  if (patch.description !== undefined) c.description = patch.description.trim() || undefined;
  if (patch.stage !== undefined) {
    c.stage = patch.stage;
    c.lateReply = undefined; // the user has decided what the reply after closing changes
  }
  if (patch.urgent !== undefined) c.urgent = patch.urgent; // false is a decision too: it is not proposed again
  if (patch.topic !== undefined) c.topic = patch.topic || undefined;
  if (patch.outcome !== undefined) c.outcome = patch.outcome ?? undefined;
  if (c.stage !== "closed") c.outcome = undefined;
  touch(db, c);
  return c;
}

/** How long a deleted thing can be brought back. */
export const TRASH_DAYS = 30;

function toTrash(db: Db, item: Omit<TrashItem, "id" | "at">) {
  db.trash.push({ id: nanoid(10), at: now(), ...item });
}

/** Takes items out of the trash for good; returns their files, to delete from disk unless something still uses them. */
export function dropTrash(db: Db, which: (x: TrashItem) => boolean): FileRef[] {
  const gone = db.trash.filter(which);
  if (!gone.length) return [];
  db.trash = db.trash.filter((x) => !gone.includes(x));
  touch(db);
  return gone.flatMap(trashFiles);
}

export const expired = (x: TrashItem, at = Date.now()) => at - Date.parse(x.at) > TRASH_DAYS * 86_400_000;

/** Puts a deleted thing back where it was. */
export function restoreTrash(db: Db, id: string): TrashItem {
  const x = db.trash.find((t) => t.id === id);
  if (!x) throw new OpError("Tego nie ma już w koszu.", 404);
  if (x.kind === "case") restoreCase(db, x);
  else if (x.kind === "inbox") db.inbox.push(x.inbox!);
  else if (x.kind === "file") restoreFile(db, x);
  else {
    const c = db.cases.find((o) => o.id === x.caseId);
    if (!c) throw new OpError(`Sprawa #${x.caseId} też jest usunięta. Najpierw przywróć sprawę.`);
    if (x.kind === "draft") restoreDraft(db, c, x);
    else if (x.kind === "observation") c.observations = [...(c.observations ?? []), x.observation!];
    else if (x.kind === "cost") c.costs = [...(c.costs ?? []), x.cost!];
    else restoreEvent(c, x);
    touch(db, c);
  }
  db.trash = db.trash.filter((t) => t !== x);
  touch(db);
  return x;
}

function restoreCase(db: Db, x: TrashItem) {
  const c = x.case!;
  if (db.cases.some((o) => o.id === c.id)) c.id = db.nextCaseId;
  db.nextCaseId = Math.max(db.nextCaseId, c.id + 1);
  db.cases.push(c);
  const related = (c.related ?? []).filter((id) => db.cases.some((o) => o.id === id));
  setRelated(c, related);
  for (const id of related) {
    const o = getCase(db, id);
    setRelated(o, [...(o.related ?? []), c.id]);
  }
  for (const a of x.also ?? []) {
    const d = db.cases.find((o) => o.id === a.caseId)?.drafts.find((o) => o.id === a.draftId);
    if (d && !d.sentAt) d.also = [...new Set([...(d.also ?? []), c.id])];
  }
}

function restoreEvent(c: Case, x: TrashItem) {
  const e = x.event!;
  c.events.push(e);
  sortEvents(c);
  c.deadlines.push(...(x.deadlines ?? []));
  for (const m of x.met ?? []) {
    const d = c.deadlines.find((o) => o.id === m.id);
    if (d && !d.doneAt) Object.assign(d, { doneAt: m.doneAt, doneEventId: e.id });
  }
  for (const s of x.sent ?? []) {
    const d = c.drafts.find((o) => o.id === s.id);
    if (d && !d.sentAt) Object.assign(d, { sentAt: s.sentAt, sentEventId: e.id });
  }
  if (x.lateReply && c.stage === "closed") c.lateReply = e.id;
}

function restoreDraft(db: Db, c: Case, x: TrashItem) {
  const d = x.draft!;
  c.drafts.push(d);
  for (const w of x.events ?? []) {
    const e = db.cases.find((o) => o.id === w.caseId)?.events.find((o) => o.id === w.eventId);
    if (e && !e.draftId) e.draftId = d.id;
  }
}

function restoreDraftFile(db: Db, x: TrashItem) {
  const c = db.cases.find((o) => o.id === x.caseId);
  const d = c?.drafts.find((o) => o.id === x.draftId);
  if (!c || !d) throw new OpError("Projekt, z którego usunięto plik, też jest usunięty. Najpierw przywróć projekt.");
  if (d.sentAt) throw new OpError("To pismo zostało już wysłane bez tego pliku.");
  if (!d.files?.some((f) => f.id === x.file!.id)) d.files = [...(d.files ?? []), { ...x.file! }];
  touch(db, c);
}

function restoreFile(db: Db, x: TrashItem) {
  if (x.draftId) return restoreDraftFile(db, x);
  const holders = (x.events ?? []).flatMap((w) => {
    const c = db.cases.find((o) => o.id === w.caseId);
    const e = c?.events.find((o) => o.id === w.eventId);
    return c && e ? [{ c, e }] : [];
  });
  if (!holders.length) throw new OpError("Zdarzenie, z którego usunięto plik, też jest usunięte. Najpierw przywróć zdarzenie.");
  for (const { c, e } of holders) {
    if (!e.files.some((f) => f.id === x.file!.id)) e.files.push({ ...x.file! });
    touch(db, c);
  }
}

export function deleteCase(db: Db, id: number): Case {
  const c = getCase(db, id);
  const also = db.cases.flatMap((o) => o.drafts.filter((d) => o !== c && d.also?.includes(id)).map((d) => ({ caseId: o.id, draftId: d.id })));
  toTrash(db, { kind: "case", label: `Sprawa #${id} ${c.title}`, demo: c.demo, case: c, also });
  db.cases = db.cases.filter((x) => x.id !== id);
  for (const o of db.cases) {
    if (o.related?.includes(id)) setRelated(o, o.related.filter((x) => x !== id));
    for (const d of o.drafts) if (d.also?.includes(id)) d.also = d.also.length > 1 ? d.also.filter((x) => x !== id) : undefined;
  }
  touch(db);
  return c;
}

function setRelated(c: Case, ids: number[]) {
  c.related = ids.length ? [...new Set(ids)].sort((a, b) => a - b) : undefined;
}

/** Marks two cases as related (both ways), or unlinks them. */
export function linkCases(db: Db, caseId: number, otherId: number, unlink = false) {
  const a = getCase(db, caseId);
  const b = getCase(db, otherId);
  if (a.id === b.id) throw new OpError("Sprawa nie może być powiązana sama ze sobą.");
  if (unlink) {
    setRelated(a, (a.related ?? []).filter((x) => x !== b.id));
    setRelated(b, (b.related ?? []).filter((x) => x !== a.id));
  } else {
    setRelated(a, [...(a.related ?? []), b.id]);
    setRelated(b, [...(b.related ?? []), a.id]);
  }
  touch(db, a);
  touch(db, b);
}

const caseFiles = (c: Case): FileRef[] => [...c.events.flatMap((e) => e.files), ...c.drafts.flatMap((d) => d.files ?? []), ...(c.costs ?? []).flatMap((x) => x.file ?? [])];

function trashFiles(x: TrashItem): FileRef[] {
  return [...(x.case ? caseFiles(x.case) : []), ...(x.event?.files ?? []), ...(x.draft?.files ?? []), ...(x.file ? [x.file] : []), ...(x.inbox?.files ?? []), ...(x.cost?.file ? [x.cost.file] : [])];
}

/** Every file the data points to, the trash included. */
export function allFiles(db: Db): FileRef[] {
  return [...db.cases.flatMap(caseFiles), ...db.rules.flatMap((r) => r.file ?? []), ...db.inbox.flatMap((i) => i.files), ...db.trash.flatMap(trashFiles)];
}

/** Files of `files` that nothing uses any more, not even the trash – safe to delete from disk. */
export function unreferenced(db: Db, files: FileRef[]): FileRef[] {
  const used = new Set(allFiles(db).map((f) => f.id));
  return files.filter((f) => !used.has(f.id));
}

/** How long the cooperative has: a number of days from the event, or a fixed date. */
export interface DeadlineInput {
  days?: number;
  /** Calendar months, counted before the days ("3 miesiące + 14 dni"). */
  months?: number;
  due?: string;
  basis: DeadlineBasis;
  source?: string;
  label?: string;
}

export interface EventInput {
  date: string;
  kind: EventKind;
  title?: string;
  description?: string;
  method?: Method;
  reference?: string;
  letterDate?: string;
  registeredDate?: string;
  dateApprox?: boolean;
  senderId?: string;
  files?: FileRef[];
  addressee?: Addressee;
  /** For my letters: organs of the cooperative that got a copy. */
  cc?: Addressee[];
  /** An outside body: my letter to it, or its reply. */
  authority?: string;
  /**
   * For a reply: the deadlines (ids) it really answers. Leave it out for all open ones started by letters
   * not newer than the reply; an empty list for an interim reply ("zlecono ekspertyzę") that meets none.
   */
  answers?: string[];
  /**
   * For my letters: the deadline for the reply. Leave it out to use the rule for its addressee or the case's
   * category (from the rules, see replyRule); null for no deadline (the case then shows "set a deadline").
   */
  replyDeadline?: DeadlineInput | null;
}

function checkPerson(db: Db, id: string | undefined) {
  if (id && !db.people.some((p) => p.id === id)) throw new OpError(`Nie ma osoby ${id}.`, 404);
}

function resolveDue(start: string, d: DeadlineInput): string {
  if (d.due) {
    checkDate(d.due, "Termin");
    return d.due;
  }
  const c = countOf(d);
  if (!c) throw new OpError("Termin: podaj liczbę dni albo datę.");
  return deadlineFrom(start, c.days, c.months);
}

function countOf(d: DeadlineInput): Count | undefined {
  if (d.due) return undefined;
  const ok = (n: number | undefined) => n === undefined || (Number.isFinite(n) && n >= 0);
  if ((d.days === undefined && !d.months) || !ok(d.days) || !ok(d.months)) return undefined;
  return { ...(d.months ? { months: Math.round(d.months) } : {}), days: Math.round(d.days ?? 0) };
}

/** Reply deadlines a reply meets when nobody says otherwise: open ones, of the same body, for letters not newer than it. */
export function answerable(c: Case, date: string, authority?: string): Deadline[] {
  return c.deadlines.filter((d) => {
    if (d.party !== "coop" || d.type !== "reply" || d.doneAt || d.dropped || (d.authority ?? "") !== (authority ?? "")) return false;
    const letter = c.events.find((e) => e.id === d.fromEventId);
    return !letter || letter.date <= date;
  });
}

const ORGANS: Addressee[] = ["admin", "board", "council", "assembly"];

function checkCc(cc: Addressee[] | undefined, to: Addressee | undefined): Addressee[] | undefined {
  if (cc?.some((x) => !ORGANS.includes(x))) throw new OpError("Do wiadomości można wskazać tylko organ spółdzielni.");
  const list = ccFor(cc, to);
  return list.length ? list : undefined;
}

export function addEvent(db: Db, caseId: number, input: EventInput): { event: CaseEvent; deadline?: Deadline } {
  const c = getCase(db, caseId);
  checkEventDates(input.kind, input);
  checkPerson(db, input.senderId);
  const event: CaseEvent = {
    id: nanoid(10),
    date: input.date,
    kind: input.kind,
    title: input.title?.trim() || defaultTitle(input.kind),
    description: input.description?.trim() || undefined,
    method: input.method,
    reference: input.reference?.trim() || undefined,
    letterDate: input.letterDate && input.letterDate !== input.date ? input.letterDate : undefined,
    registeredDate: input.registeredDate && input.registeredDate !== input.date ? input.registeredDate : undefined,
    dateApprox: input.dateApprox || undefined,
    senderId: input.senderId || undefined,
    files: input.files ?? [],
    authority: input.authority?.trim() || undefined,
  };
  if (OUTGOING_KINDS.includes(input.kind)) event.addressee = event.authority ? "external" : input.addressee || undefined;
  if (OUTGOING_KINDS.includes(input.kind)) event.cc = checkCc(input.cc, event.addressee);
  if (event.addressee === "external" && !event.authority) throw new OpError("Podaj nazwę organu zewnętrznego.");
  c.events.push(event);
  sortEvents(c);

  let deadline: Deadline | undefined;
  if (OUTGOING_KINDS.includes(input.kind)) {
    if (c.stage !== "closed") c.stage = input.kind === "appeal" || c.stage === "escalated" ? "escalated" : "waiting";
    let d = input.replyDeadline;
    if (d === undefined) {
      const rule = replyRule(scopedDb(db, c), c.category, input.kind, event.addressee);
      d = rule ? { days: rule.days, months: rule.months, basis: "rules", source: rule.source } : null;
    }
    if (d) {
      deadline = {
        id: nanoid(10),
        party: "coop",
        type: "reply",
        label: d.label?.trim() || `Odpowiedź na: ${event.title}`,
        due: resolveDue(event.date, d),
        basis: d.basis,
        source: d.source?.trim() || undefined,
        fromEventId: event.id,
        count: countOf(d),
        authority: event.authority,
      };
      c.deadlines.push(deadline);
    }
    if (input.kind === "appeal")
      for (const x of c.deadlines) {
        if (x.appeal && x.party === "me" && !x.doneAt && !x.dropped) {
          x.doneAt = event.date;
          x.doneEventId = event.id;
        }
      }
  } else if (input.kind === "response") {
    const can = answerable(c, event.date, event.authority);
    const met = input.answers ? can.filter((d) => input.answers!.includes(d.id)) : can;
    for (const d of met) {
      d.doneAt = event.date;
      d.doneEventId = event.id;
    }
    // An old letter added later, or an interim reply, does not end the waiting.
    const waiting = c.deadlines.some((d) => d.party === "coop" && d.type === "reply" && !d.doneAt && !d.dropped);
    const newer = c.events.some((e) => OUTGOING_KINDS.includes(e.kind) && e.date > event.date);
    const interim = input.answers?.length === 0;
    if (c.stage !== "closed" && !waiting && !newer && !interim) c.stage = "answered";
    // A closed case keeps its outcome, but news in it must not go unnoticed.
    if (c.stage === "closed" && c.events.at(-1) === event) c.lateReply = event.id;
  }
  touch(db, c);
  return { event, deadline };
}

function defaultTitle(kind: EventKind): string {
  return {
    submitted: "Zgłoszenie",
    reminder: "Ponaglenie",
    appeal: "Odwołanie",
    letter: "Pismo",
    response: "Odpowiedź spółdzielni",
    call: "Rozmowa telefoniczna",
    visit: "Wizyta",
    inspection: "Oględziny",
    note: "Notatka",
  }[kind];
}

export interface EventPatch {
  date?: string;
  /** A wrong kind picked by mistake; its deadlines are set up anew. */
  kind?: EventKind;
  title?: string;
  description?: string;
  method?: Method | null;
  reference?: string;
  /** null clears it. */
  letterDate?: string | null;
  registeredDate?: string | null;
  dateApprox?: boolean;
  senderId?: string | null;
  addressee?: Addressee | null;
  cc?: Addressee[];
  authority?: string | null;
  accepted?: boolean;
  /** I keep the proof of delivery outside Cerber. */
  proof?: boolean;
}

/** The same letter in the other cases it is linked to (see shareEvent). */
function linkedCopies(db: Db, e: CaseEvent): { c: Case; e: CaseEvent }[] {
  if (!e.linkId) return [];
  const out: { c: Case; e: CaseEvent }[] = [];
  for (const c of db.cases) for (const x of c.events) if (x.linkId === e.linkId && x !== e) out.push({ c, e: x });
  return out;
}

/**
 * The date of a letter was corrected: deadlines counted from it move too, and deadlines it met are met
 * on the new date. Dates given outright (a promise, a date set by hand) stay.
 */
function moveDeadlines(db: Db, c: Case, e: CaseEvent, date: string) {
  for (const d of c.deadlines) {
    if (d.doneEventId === e.id) d.doneAt = date;
    if (d.fromEventId !== e.id) continue;
    let count = d.count;
    if (!count && d.basis === "rules" && d.type === "reply") {
      // Saved before Cerber kept the count: recognise it by the rule that gave this very date.
      const own = scopedDb(db, c);
      const r = replyRule(own, c.category, e.kind, e.addressee) ?? own.deadlineRules.find((x) => x.category === c.category);
      if (r && deadlineFrom(e.date, r.days, "months" in r ? r.months : 0) === d.due) count = { days: r.days, ...("months" in r && r.months ? { months: r.months } : {}) };
    }
    if (!count) continue;
    d.count = count;
    d.due = deadlineFrom(date, count.days, count.months);
  }
}

/**
 * The event was saved as the wrong kind. What it did to the deadlines is undone and done again as the right one, by the
 * rules of addEvent; the event itself stays the same one, with its files, analysis and links.
 */
function changeKind(db: Db, c: Case, e: CaseEvent, kind: EventKind, patch: EventPatch) {
  const letter = OUTGOING_KINDS.includes(e.kind);
  const toLetter = OUTGOING_KINDS.includes(kind);
  if (!letter && e.kind !== "response" && !toLetter && kind !== "response") {
    if (e.title === defaultTitle(e.kind)) e.title = defaultTitle(kind);
    e.kind = kind;
    return;
  }
  const started = c.deadlines.find((d) => d.fromEventId === e.id && d.type === "reply" && d.party === "coop");
  const stage = c.stage;
  const newest = c.events.at(-1) === e;
  reopenDeadlines(c, e.id);
  c.deadlines = c.deadlines.filter((d) => d !== started);
  c.events = c.events.filter((x) => x !== e);
  // A time given by the letter or by hand holds for the corrected letter too; one from the rules depends on its kind.
  const replyDeadline: EventInput["replyDeadline"] = !letter || started?.basis === "rules" ? undefined : started ? { ...(started.count ?? { due: started.due }), basis: started.basis, source: started.source, label: started.label } : null;
  const addressee = patch.addressee !== undefined ? (patch.addressee ?? undefined) : e.addressee;
  const authority = patch.authority !== undefined ? (patch.authority ?? undefined) : e.authority;
  const { event: fresh, deadline } = addEvent(db, c.id, { ...e, kind, title: e.title === defaultTitle(e.kind) ? undefined : e.title, authority, addressee: toLetter ? addressee : undefined, cc: toLetter ? e.cc : undefined, replyDeadline });
  if (deadline && started) deadline.id = started.id;
  for (const d of c.deadlines) {
    if (d.fromEventId === fresh.id) d.fromEventId = e.id;
    if (d.doneEventId === fresh.id) d.doneEventId = e.id;
  }
  if (c.lateReply === fresh.id) c.lateReply = e.id;
  Object.assign(e, { kind, title: fresh.title, addressee: fresh.addressee, authority: fresh.authority, cc: fresh.cc });
  c.events = c.events.map((x) => (x === fresh ? e : x));
  if (!newest) c.stage = stage;
  else if (c.stage === "answered" && kind !== "response") c.stage = c.deadlines.some((d) => d.party === "coop" && d.type === "reply" && !d.doneAt && !d.dropped) ? "waiting" : c.stage;
}

function applyEventPatch(db: Db, c: Case, e: CaseEvent, patch: EventPatch) {
  if (patch.kind !== undefined && patch.kind !== e.kind) changeKind(db, c, e, patch.kind, patch);
  if (patch.date !== undefined && patch.date !== e.date) {
    moveDeadlines(db, c, e, patch.date);
    e.date = patch.date;
    sortEvents(c);
  }
  if (patch.addressee !== undefined) e.addressee = patch.addressee ?? undefined;
  if (patch.cc !== undefined || patch.addressee !== undefined) e.cc = checkCc(patch.cc ?? e.cc, e.addressee);
  if (patch.authority !== undefined) {
    e.authority = patch.authority?.trim() || undefined;
    for (const d of c.deadlines) if (d.fromEventId === e.id && d.type === "reply") d.authority = e.authority;
  }
  if (patch.title !== undefined) e.title = patch.title.trim() || defaultTitle(e.kind);
  if (patch.description !== undefined) e.description = patch.description.trim() || undefined;
  if (patch.method !== undefined) e.method = patch.method ?? undefined;
  if (patch.reference !== undefined) e.reference = patch.reference.trim() || undefined;
  if (patch.letterDate !== undefined) e.letterDate = patch.letterDate && patch.letterDate !== e.date ? patch.letterDate : undefined;
  if (patch.registeredDate !== undefined) e.registeredDate = patch.registeredDate && patch.registeredDate !== e.date ? patch.registeredDate : undefined;
  if (patch.dateApprox !== undefined) e.dateApprox = patch.dateApprox || undefined;
  if (patch.senderId !== undefined) e.senderId = patch.senderId || undefined;
  if (patch.proof !== undefined) e.proof = patch.proof || undefined;
  touch(db, c);
}

/** Changes an event – and its copies in linked cases, since it is the same letter. */
export function updateEvent(db: Db, caseId: number, eventId: string, patch: EventPatch): CaseEvent {
  const c = getCase(db, caseId);
  const e = getEvent(c, eventId);
  const kind = patch.kind ?? e.kind;
  if (!EVENT_KINDS.includes(kind)) throw new OpError("Nieznany rodzaj zdarzenia.");
  if (e.draftId && !OUTGOING_KINDS.includes(kind)) throw new OpError("To pismo powstało z projektu, więc może być tylko pismem ode mnie.");
  // Only what changes is checked: an old event with a doubtful date can still be corrected in other ways.
  const dates = { date: patch.date ?? e.date, letterDate: patch.letterDate !== undefined ? patch.letterDate : e.letterDate, registeredDate: patch.registeredDate !== undefined ? patch.registeredDate : e.registeredDate };
  if (dates.date !== e.date || (dates.letterDate ?? undefined) !== e.letterDate || (dates.registeredDate ?? undefined) !== e.registeredDate) checkEventDates(kind, dates);
  checkPerson(db, patch.senderId ?? undefined);
  applyEventPatch(db, c, e, patch);
  if (patch.accepted !== undefined) e.accepted = patch.accepted || undefined; // per case, like the analysis
  for (const x of linkedCopies(db, e)) applyEventPatch(db, x.c, x.e, patch);
  return e;
}

/**
 * Puts the same letter into another case (one letter answering two cases, or my e-mail about both):
 * a copy with the same files and details, linked so that edits reach both. The analysis stays per
 * case – the letter answers different points in each. In the other case it starts or meets
 * deadlines like any letter (addEvent).
 */
export function shareEvent(db: Db, caseId: number, eventId: string, otherCaseId: number, replyDeadline?: DeadlineInput | null): { event: CaseEvent; deadline?: Deadline } {
  const c = getCase(db, caseId);
  const e = getEvent(c, eventId);
  const other = getCase(db, otherCaseId);
  if (other.id === c.id) throw new OpError("To ta sama sprawa.");
  if (e.linkId && other.events.some((x) => x.linkId === e.linkId)) throw new OpError(`To pismo jest już w sprawie #${other.id}.`);
  e.linkId ??= nanoid(10);
  const res = addEvent(db, other.id, {
    date: e.date,
    kind: e.kind,
    title: e.title,
    description: e.description,
    method: e.method,
    reference: e.reference,
    letterDate: e.letterDate,
    registeredDate: e.registeredDate,
    dateApprox: e.dateApprox,
    senderId: e.senderId,
    files: e.files.map((f) => ({ ...f })),
    addressee: e.addressee,
    cc: e.cc,
    authority: e.authority,
    replyDeadline,
  });
  res.event.linkId = e.linkId;
  linkCases(db, c.id, other.id);
  return res;
}

/**
 * Links two events that are already the same letter in two cases (added twice before). Files with
 * the same name and size become one; returns the duplicates no longer used, to delete from disk.
 */
export function linkEvents(db: Db, caseId: number, eventId: string, otherCaseId: number, otherEventId: string): FileRef[] {
  const c = getCase(db, caseId);
  const e = getEvent(c, eventId);
  const other = getCase(db, otherCaseId);
  const o = getEvent(other, otherEventId);
  if (e === o) throw new OpError("To to samo zdarzenie.");
  if (e.kind !== o.kind) throw new OpError("Połączyć można tylko zdarzenia tego samego rodzaju (to samo pismo).");
  const id = e.linkId ?? o.linkId ?? nanoid(10);
  for (const x of [e, o, ...linkedCopies(db, e).map((l) => l.e), ...linkedCopies(db, o).map((l) => l.e)]) x.linkId = id;
  const replaced: FileRef[] = [];
  const files: FileRef[] = [];
  for (const f of o.files) {
    const same = e.files.find((x) => x.name === f.name && x.size === f.size);
    if (same) {
      if (same.id !== f.id) replaced.push(f);
      files.push({ ...same });
    } else files.push(f);
  }
  o.files = files;
  // The first event gets the files only the other one had.
  for (const f of o.files) if (!e.files.some((x) => x.id === f.id)) e.files.push({ ...f });
  linkCases(db, c.id, other.id);
  return unreferenced(db, replaced);
}

function reopenDeadlines(c: Case, eventId: string) {
  for (const d of c.deadlines) {
    if (d.doneEventId !== eventId) continue;
    d.doneAt = undefined;
    d.doneEventId = undefined;
  }
}

/** Removes an event, the deadlines it started, and reopens the deadlines it met. Returns its files. */
export function deleteEvent(db: Db, caseId: number, eventId: string): FileRef[] {
  const c = getCase(db, caseId);
  const e = getEvent(c, eventId);
  toTrash(db, {
    kind: "event",
    label: `${e.title} z ${formatDate(e.date)}`,
    caseId,
    demo: c.demo,
    event: e,
    deadlines: c.deadlines.filter((d) => d.fromEventId === eventId),
    met: c.deadlines.filter((d) => d.doneEventId === eventId && d.fromEventId !== eventId && d.doneAt).map((d) => ({ id: d.id, doneAt: d.doneAt! })),
    sent: c.drafts.filter((d) => d.sentEventId === eventId && d.sentAt).map((d) => ({ id: d.id, sentAt: d.sentAt! })),
    lateReply: c.lateReply === eventId || undefined,
  });
  c.events = c.events.filter((x) => x.id !== eventId);
  c.deadlines = c.deadlines.filter((d) => d.fromEventId !== eventId);
  reopenDeadlines(c, eventId);
  if (c.lateReply === eventId) c.lateReply = undefined;
  // The draft it was sent from is unsent again.
  for (const d of c.drafts) {
    if (d.sentEventId === eventId) {
      d.sentAt = undefined;
      d.sentEventId = undefined;
    }
  }
  touch(db, c);
  return e.files;
}

export function attachFiles(db: Db, caseId: number, eventId: string, files: FileRef[]): CaseEvent {
  const c = getCase(db, caseId);
  const e = getEvent(c, eventId);
  e.files.push(...files);
  for (const x of linkedCopies(db, e)) {
    x.e.files.push(...files.map((f) => ({ ...f })));
    touch(db, x.c);
  }
  touch(db, c);
  return e;
}

/** Removes a file from the event (and its linked copies). Delete it from disk only if unreferenced. */
export function removeFile(db: Db, caseId: number, eventId: string, fileId: string): FileRef {
  const c = getCase(db, caseId);
  const e = getEvent(c, eventId);
  const f = e.files.find((x) => x.id === fileId);
  if (!f) throw new OpError("Nie ma takiego pliku.", 404);
  const copies = linkedCopies(db, e).filter((x) => x.e.files.some((y) => y.id === fileId));
  toTrash(db, { kind: "file", label: `Plik ${f.name}`, caseId, demo: c.demo, file: { ...f }, events: [{ caseId, eventId }, ...copies.map((x) => ({ caseId: x.c.id, eventId: x.e.id }))] });
  e.files = e.files.filter((x) => x.id !== fileId);
  for (const x of linkedCopies(db, e)) {
    x.e.files = x.e.files.filter((y) => y.id !== fileId);
    touch(db, x.c);
  }
  touch(db, c);
  return f;
}

export interface NewDeadline extends DeadlineInput {
  party: Party;
  type?: "reply" | "task";
  label: string;
  /** Counted from this date when `days` is given; defaults to the event's date, or today. */
  from?: string;
  fromEventId?: string;
  /** My time to appeal; the appeal meets it. */
  appeal?: boolean;
}

export function addDeadline(db: Db, caseId: number, input: NewDeadline, todayIso: string): Deadline {
  const c = getCase(db, caseId);
  if (!input.label.trim()) throw new OpError("Termin musi mieć opis.");
  const ev = input.fromEventId ? getEvent(c, input.fromEventId) : undefined;
  const start = input.from ?? ev?.date ?? todayIso;
  checkDate(start, "Początek terminu");
  const d: Deadline = {
    id: nanoid(10),
    party: input.party,
    type: input.type ?? "task",
    label: input.label.trim(),
    due: resolveDue(start, input),
    basis: input.basis,
    source: input.source?.trim() || undefined,
    fromEventId: ev?.id,
    count: ev ? countOf(input) : undefined,
    authority: ev?.authority,
    appeal: input.appeal || undefined,
  };
  c.deadlines.push(d);
  touch(db, c);
  return d;
}

export interface DeadlinePatch {
  label?: string;
  due?: string;
  basis?: DeadlineBasis;
  source?: string;
  doneAt?: string | null;
  dropped?: boolean;
  /**
   * The cooperative moved its promise on this date: the old due date goes to the history (a broken
   * promise when it had already passed). Without it a new `due` is a correction.
   */
  movedOn?: string;
  /** Earlier dates of this promise to record (e.g. from old letters), each with when it was replaced. */
  earlier?: DeadlineMove[];
}

function recordMove(d: Deadline, m: DeadlineMove) {
  const h = [...(d.history ?? []), m].sort((a, b) => a.movedOn.localeCompare(b.movedOn) || a.due.localeCompare(b.due));
  d.history = h.filter((x, i) => !i || x.due !== h[i - 1].due || x.movedOn !== h[i - 1].movedOn);
}

export function updateDeadline(db: Db, caseId: number, deadlineId: string, patch: DeadlinePatch): Deadline {
  const c = getCase(db, caseId);
  const d = c.deadlines.find((x) => x.id === deadlineId);
  if (!d) throw new OpError("Nie ma takiego terminu.", 404);
  if (patch.label !== undefined && patch.label.trim()) d.label = patch.label.trim();
  for (const m of patch.earlier ?? []) {
    checkDate(m.due, "Wcześniejszy termin");
    checkDate(m.movedOn, "Data przesunięcia");
    recordMove(d, { due: m.due, movedOn: m.movedOn, source: m.source?.trim() || undefined });
  }
  if (patch.due !== undefined) {
    checkDate(patch.due, "Termin");
    if (patch.movedOn && patch.due !== d.due) {
      checkDate(patch.movedOn, "Data przesunięcia");
      recordMove(d, { due: d.due, movedOn: patch.movedOn, source: d.source });
    }
    if (patch.due !== d.due) d.count = undefined;
    d.due = patch.due;
  }
  if (patch.basis !== undefined) d.basis = patch.basis;
  if (patch.source !== undefined) d.source = patch.source.trim() || undefined;
  if (patch.doneAt !== undefined) {
    if (patch.doneAt) {
      checkDate(patch.doneAt, "Data spełnienia");
      if (patch.doneAt > today()) throw new OpError(`Data spełnienia: ${formatDate(patch.doneAt)} jeszcze nie nadeszła.`);
    }
    d.doneAt = patch.doneAt ?? undefined;
    if (!patch.doneAt) d.doneEventId = undefined;
  }
  if (patch.dropped !== undefined) d.dropped = patch.dropped || undefined;
  touch(db, c);
  return d;
}

export function deleteDeadline(db: Db, caseId: number, deadlineId: string) {
  const c = getCase(db, caseId);
  c.deadlines = c.deadlines.filter((x) => x.id !== deadlineId);
  touch(db, c);
}

export interface AnalysisInput extends Omit<Analysis, "at"> {
  /**
   * What the cooperative promises to do and by when ("wymiana pionu do 30.06"). `replaces`: the id of
   * an earlier deadline for the same promise – it is moved to the new date and keeps its history.
   */
  commitments?: { label: string; due: string; source?: string; replaces?: string }[];
  /** What I have to do and by when (an appeal within 14 days…). */
  myDeadlines?: { label: string; due: string; source?: string }[];
}

export function saveAnalysis(db: Db, caseId: number, eventId: string, input: AnalysisInput): { event: CaseEvent; added: Deadline[]; moved: Deadline[] } {
  const c = getCase(db, caseId);
  const e = getEvent(c, eventId);
  const { commitments, myDeadlines, ...analysis } = input;
  if (analysis.formal) {
    const f = analysis.formal;
    analysis.formal = { signer: f.signer, signedBy: f.signedBy?.trim() || undefined, appealInstruction: f.appealInstruction, justification: f.justification };
  }
  e.analysis = { ...analysis, at: now() };
  const added: Deadline[] = [];
  const moved: Deadline[] = [];
  const add = (party: Party, list: AnalysisInput["commitments"]) => {
    for (const x of list ?? []) {
      checkDate(x.due, `Termin "${x.label}"`);
      // The same promise again, with a later date: move the old deadline instead of adding one.
      if (x.replaces) {
        const old = c.deadlines.find((d) => d.id === x.replaces);
        if (!old) throw new OpError(`Nie ma terminu ${x.replaces} do przesunięcia.`, 404);
        if (old.fromEventId !== e.id) {
          if (old.due !== x.due) recordMove(old, { due: old.due, movedOn: e.letterDate ?? e.date, source: old.source });
          old.fromEventId = e.id;
          old.doneAt = undefined;
          old.doneEventId = undefined;
          old.dropped = undefined;
          moved.push(old);
        }
        old.label = x.label;
        old.due = x.due;
        old.source = x.source ?? `${e.title}, ${e.date}`;
        continue;
      }
      // Saving the analysis again must not duplicate its deadlines.
      const same = c.deadlines.find((d) => d.fromEventId === e.id && d.party === party && d.label === x.label);
      if (same) {
        same.due = x.due;
        same.source = x.source ?? same.source;
        continue;
      }
      const d: Deadline = {
        id: nanoid(10),
        party,
        type: "task",
        label: x.label,
        due: x.due,
        basis: "letter",
        source: x.source ?? `${e.title}, ${e.date}`,
        fromEventId: e.id,
        appeal: (party === "me" && /odwoł/i.test(x.label)) || undefined,
      };
      c.deadlines.push(d);
      added.push(d);
    }
  };
  add("coop", commitments);
  add("me", myDeadlines);
  const appeal = appealDeadline(db, c, e);
  if (appeal) added.push(appeal);
  touch(db, c);
  return { event: e, added, moved };
}

/**
 * An organ refused: the statute gives me so many days to appeal. Only from a saved rule, never guessed,
 * and only for a decision signed by the organ itself.
 */
function appealDeadline(db: Db, c: Case, e: CaseEvent): Deadline | undefined {
  const a = e.analysis;
  const signer = a?.formal?.signer;
  if (e.authority || (a?.decision !== "refused" && a?.decision !== "partly") || (signer !== "board" && signer !== "council")) return undefined;
  const rule = scopedDb(db, c).organRules.find((r) => r.organ === signer)?.appeal;
  if (!rule || c.deadlines.some((d) => d.appeal && d.fromEventId === e.id)) return undefined;
  const count = { ...(rule.months ? { months: rule.months } : {}), days: rule.days };
  const d: Deadline = {
    id: nanoid(10),
    party: "me",
    type: "task",
    label: signer === "board" ? "Odwołanie do Rady Nadzorczej" : "Odwołanie do Walnego Zgromadzenia",
    due: deadlineFrom(e.date, rule.days, rule.months),
    basis: "rules",
    source: rule.source,
    fromEventId: e.id,
    count,
    appeal: true,
  };
  c.deadlines.push(d);
  return d;
}

export interface CompleteInput {
  topic?: string;
  urgent?: boolean;
  /** Addressees of my letters, by event id. */
  addressees?: Record<string, Addressee>;
  /** About one reply: who signed it, what it decides, why its points (by index) are open. */
  reply?: { eventId: string; signer?: Signer; decision?: Decision; gaps?: Record<number, Gap> };
}

/**
 * Fills in what an older case lacks (lib/complete.ts), as approved by the user. Deadlines already saved stay as they
 * are; a refusal by an organ starts my time to appeal only when it has not run out yet.
 */
export function completeCase(db: Db, caseId: number, input: CompleteInput, todayIso: string): Case {
  const c = getCase(db, caseId);
  // Everything is checked first, so that nothing is saved in part.
  const letters = Object.entries(input.addressees ?? {}).map(([id, to]) => ({ e: getEvent(c, id), to }));
  for (const { e, to } of letters) {
    if (!OUTGOING_KINDS.includes(e.kind)) throw new OpError("Adresata ma tylko pismo ode mnie.");
    if (to === "external") throw new OpError("Nazwę organu zewnętrznego wpisz w edycji pisma.");
  }
  const r = input.reply;
  const reply = r && getEvent(c, r.eventId);
  if (r && !reply!.analysis) throw new OpError("Ta odpowiedź nie ma jeszcze analizy.");
  if (input.topic) c.topic = input.topic;
  if (input.urgent !== undefined) c.urgent = input.urgent;
  for (const { e, to } of letters) updateEvent(db, c.id, e.id, { addressee: to }); // the same letter in other cases too
  if (r) {
    const a = reply!.analysis!;
    if (r.signer) a.formal = { ...a.formal, signer: r.signer };
    if (r.decision) a.decision = r.decision;
    for (const [i, gap] of Object.entries(r.gaps ?? {})) if (a.points?.[Number(i)]) a.points[Number(i)].gap = gap;
    const appeal = appealDeadline(db, c, reply!);
    if (appeal && appeal.due < todayIso) c.deadlines = c.deadlines.filter((d) => d !== appeal);
  }
  touch(db, c);
  return c;
}

/** What a draft becomes when it is sent. */
export interface CallInput {
  date: string;
  /** Who I spoke to. */
  who?: string;
  text: string;
  /** What they promised, and by when. */
  promise?: string;
  due?: string;
}

/** A phone call on the timeline; a promise with a date becomes the cooperative's deadline. */
export function noteCall(db: Db, caseId: number, input: CallInput): { event: CaseEvent; deadline?: Deadline } {
  const who = input.who?.trim();
  const promise = input.promise?.trim();
  if (!input.text.trim() && !promise) throw new OpError("Napisz, co ustalono.");
  if (input.due && !promise) throw new OpError("Napisz, co obiecano do tego dnia.");
  if (input.due) checkDate(input.due, "Termin obietnicy");
  const description = [input.text.trim(), promise && `Obietnica: ${promise}${input.due ? `, do ${formatDate(input.due)}` : ", bez podanej daty"}.`].filter(Boolean).join("\n");
  const { event } = addEvent(db, caseId, { date: input.date, kind: "call", title: who ? `Telefon: ${who}` : undefined, description });
  if (!promise || !input.due) return { event };
  const deadline = addDeadline(db, caseId, { party: "coop", label: promise, due: input.due, basis: "manual", source: `telefon z ${formatDate(input.date)}${who ? `, ${who}` : ""}`, fromEventId: event.id }, today());
  return { event, deadline };
}

function checkPast(date: string, what: string) {
  checkDate(date, what);
  if (date > today()) throw new OpError(`${what} jeszcze nie nadeszła.`);
}

export function addObservation(db: Db, caseId: number, input: Omit<Observation, "id">): Observation {
  const c = getCase(db, caseId);
  checkPast(input.date, "Data obserwacji");
  if (input.time && !/^([01]\d|2[0-3]):[0-5]\d$/.test(input.time)) throw new OpError("Podaj godzinę, np. 22:30.");
  if (!input.what?.trim()) throw new OpError("Napisz, co zaobserwowano.");
  const x: Observation = { id: nanoid(10), date: input.date, time: input.time || undefined, what: input.what.trim(), value: input.value?.trim() || undefined, note: input.note?.trim() || undefined };
  c.observations = [...(c.observations ?? []), x];
  touch(db, c);
  return x;
}

export function deleteObservation(db: Db, caseId: number, id: string) {
  const c = getCase(db, caseId);
  const x = c.observations?.find((o) => o.id === id);
  if (!x) throw new OpError("Nie ma takiej obserwacji.", 404);
  toTrash(db, { kind: "observation", label: `Obserwacja z ${formatDate(x.date)}: ${x.what}`, caseId, demo: c.demo, observation: x });
  c.observations = c.observations!.filter((o) => o !== x);
  touch(db, c);
}

/** `amount` in grosze. */
export function addCost(db: Db, caseId: number, input: Omit<Cost, "id">): Cost {
  const c = getCase(db, caseId);
  checkPast(input.date, "Data kosztu");
  if (!input.label?.trim()) throw new OpError("Napisz, za co jest ta kwota.");
  if (!Number.isSafeInteger(input.amount) || input.amount <= 0) throw new OpError("Podaj kwotę większą od zera, np. 249,90.");
  if (!(input.kind in COST_LABEL)) throw new OpError("Nieznany rodzaj kwoty.");
  const x: Cost = { id: nanoid(10), date: input.date, kind: input.kind, label: input.label.trim(), amount: input.amount, file: input.file };
  c.costs = [...(c.costs ?? []), x];
  touch(db, c);
  return x;
}

export function deleteCost(db: Db, caseId: number, id: string) {
  const c = getCase(db, caseId);
  const x = c.costs?.find((o) => o.id === id);
  if (!x) throw new OpError("Nie ma takiej kwoty.", 404);
  toTrash(db, { kind: "cost", label: `Kwota: ${x.label}`, caseId, demo: c.demo, cost: x });
  c.costs = c.costs!.filter((o) => o !== x);
  touch(db, c);
}

const SUIT_DAYS = 42;

export interface SuitInput {
  /** The day of the General Meeting; when it met in parts, the first of them is the safe choice. */
  meeting: string;
  /**
   * What the six weeks are counted from: the meeting; the day I learned of the resolution, when I was absent because
   * the meeting was wrongly convened; or the notice, when the act or the statute requires one (§ 7).
   */
  from: "meeting" | "learned" | "notice";
  /** The day of that, for "learned" and "notice". */
  date?: string;
}

/**
 * My time to sue for a resolution of the General Meeting to be set aside. Unlike other deadlines it is not moved past
 * a weekend: whether that rule applies here is for a lawyer to say, and the earlier day is always safe.
 */
export function addSuitDeadline(db: Db, caseId: number, input: SuitInput): Deadline {
  const c = getCase(db, caseId);
  checkPast(input.meeting, "Data zebrania");
  let start = input.meeting;
  if (input.from !== "meeting") {
    if (!input.date) throw new OpError(input.from === "learned" ? "Podaj dzień, w którym dowiedziałeś się o uchwale." : "Podaj dzień zawiadomienia o uchwale.");
    checkPast(input.date, "Ta data");
    if (input.date < input.meeting) throw new OpError("Ta data jest wcześniejsza niż zebranie.");
    start = input.date;
  }
  if (c.deadlines.some((d) => d.source === SUIT_SOURCE && !d.doneAt && !d.dropped)) throw new OpError("Ten termin jest już w sprawie. Popraw go w Terminach.");
  const six = addDays(start, SUIT_DAYS);
  const year = addDays(input.meeting, 364);
  const due = input.from === "learned" && year < six ? year : six;
  return addDeadline(db, caseId, { party: "me", label: "Pozew o uchylenie uchwały Walnego Zgromadzenia", due, basis: "law", source: SUIT_SOURCE }, today());
}

export type DraftMeta = Pick<Draft, "claim" | "kind" | "addressee" | "cc" | "authority" | "senderId" | "files" | "replyDays" | "meets" | "also"> & {
  /** Neighbours who support the letter; null: it is not a group letter any more. */
  group?: string[] | null;
};

function applyDraftMeta(db: Db, c: Case, d: Draft, m: Partial<Record<keyof DraftMeta, unknown>>) {
  const meta = m as Partial<DraftMeta>;
  if (meta.kind && !OUTGOING_KINDS.includes(meta.kind)) throw new OpError("Projekt to pismo ode mnie (zgłoszenie, ponaglenie, odwołanie albo pismo).");
  if (meta.senderId) checkPerson(db, meta.senderId);
  if (meta.kind !== undefined) d.kind = meta.kind || undefined;
  if (meta.addressee !== undefined) d.addressee = meta.addressee || undefined;
  if (meta.authority !== undefined) d.authority = meta.authority?.trim() || undefined;
  if (d.addressee !== undefined && d.addressee !== "external") d.authority = undefined;
  if (d.authority) d.addressee = "external";
  if (meta.cc !== undefined || (d.cc && meta.addressee !== undefined)) {
    d.cc = checkCc(meta.cc ?? d.cc, d.addressee);
    d.body = withCc(d.body, d.cc);
  }
  if (meta.group !== undefined) {
    d.group = meta.group ? [...new Set(meta.group.map((x) => x.trim()).filter(Boolean))] : undefined;
    d.body = withGroup(d.body, !!d.group, d.cc);
  }
  if (meta.senderId !== undefined) d.senderId = meta.senderId || undefined;
  if (meta.replyDays !== undefined) {
    if (meta.replyDays && (!Number.isInteger(meta.replyDays) || meta.replyDays < 1)) throw new OpError("Liczba dni musi być dodatnia.");
    d.replyDays = meta.replyDays || undefined;
  }
  if (meta.meets !== undefined) {
    if (meta.meets && !c.deadlines.some((x) => x.id === meta.meets && x.party === "me")) throw new OpError("Pismo może spełnić tylko Twój własny termin w tej sprawie.", 404);
    d.meets = meta.meets || undefined;
  }
  if (meta.also !== undefined) {
    const ids = [...new Set(meta.also)].filter((id) => id !== c.id);
    for (const id of ids) getCase(db, id);
    d.also = ids.length ? ids : undefined;
  }
  if (meta.claim && !d.claim) {
    d.claim = true;
    const receipts = (c.costs ?? []).flatMap((x) => (x.file && x.kind !== "paid" ? [{ ...x.file }] : []));
    if (receipts.length) d.files = [...(d.files ?? []), ...receipts];
  }
  if (meta.files?.length) d.files = [...(d.files ?? []), ...meta.files];
}

export function addDraft(db: Db, caseId: number, title: string, body: string, meta: DraftMeta = {}): Draft {
  const c = getCase(db, caseId);
  const d: Draft = { id: nanoid(10), at: now(), title: title.trim() || "Projekt pisma", body };
  applyDraftMeta(db, c, d, meta);
  c.drafts.push(d);
  touch(db, c);
  return d;
}

/**
 * Cases where the cooperative's time has passed and nothing is prepared yet. Not when a reply is waiting to be read, in
 * the case or in the inbox: a reminder would then claim something untrue.
 */
export function lettersDue(db: Db, today: string): { c: Case; deadline: Deadline; variant: LetterVariant }[] {
  const arrived = new Set(db.inbox.filter((x) => inboxEvent(db, x, today).kind === "response").map((x) => inboxMatches(db, x)[0]?.caseId));
  return db.cases.flatMap((c) => {
    if (c.demo || arrived.has(c.id)) return [];
    const st = caseStatus(c, today);
    if (st.unsent.length || st.toAnalyze.length) return [];
    const deadline = st.open.find((s) => s.state === "late" && s.deadline.party === "coop" && !s.chased)?.deadline;
    const action = deadline && nextStep(c, st)?.primary;
    // An outside body is not the cooperative: its reminder is for the user to decide.
    if (!deadline || deadline.authority || deadline.prepared === deadline.due || action?.type !== "compose") return [];
    return [{ c, deadline, variant: action.variant }];
  });
}

/** Prepares the letter the next step asks for, once for each missed date. It is a draft: only the user sends it. */
export function prepareLetters(db: Db, today: string): { caseId: number; draft: Draft }[] {
  return lettersDue(db, today).map(({ c, deadline, variant }) => {
    const { title, body, ...meta } = replyLetter(db, c, today, { variant });
    const draft = addDraft(db, c.id, title, body, meta);
    draft.auto = deadline.id;
    deadline.prepared = deadline.due;
    return { caseId: c.id, draft };
  });
}

export function getDraft(c: Case, draftId: string): Draft {
  const d = c.drafts.find((x) => x.id === draftId);
  if (!d) throw new OpError("Nie ma takiego projektu pisma.", 404);
  return d;
}

/** Changes a draft that has not been sent; a sent one is the record of what I wrote. */
export function updateDraft(db: Db, caseId: number, draftId: string, patch: { title?: string; body?: string } & DraftMeta): Draft {
  const c = getCase(db, caseId);
  const d = getDraft(c, draftId);
  if (d.sentAt) throw new OpError("To pismo zostało już wysłane – zapisz nowy projekt.");
  if (patch.title !== undefined) d.title = patch.title.trim() || d.title;
  if (patch.body !== undefined) {
    if (!patch.body.trim()) throw new OpError("Pismo nie może być puste.");
    d.body = patch.body;
  }
  applyDraftMeta(db, c, d, patch);
  d.editedAt = now();
  touch(db, c);
  return d;
}

/** Takes a file off a draft that has not been sent. */
export function removeDraftFile(db: Db, caseId: number, draftId: string, fileId: string): FileRef {
  const c = getCase(db, caseId);
  const d = getDraft(c, draftId);
  const f = d.files?.find((x) => x.id === fileId);
  if (!f) throw new OpError("Nie ma takiego pliku.", 404);
  if (d.sentAt) throw new OpError("To pismo zostało już wysłane.");
  toTrash(db, { kind: "file", label: `Załącznik ${f.name}`, caseId, demo: c.demo, file: { ...f }, draftId });
  d.files = d.files!.filter((x) => x.id !== fileId);
  touch(db, c);
  return f;
}

/** Removes a draft; returns its files (the letter sent from it may still use them). */
export function deleteDraft(db: Db, caseId: number, draftId: string): FileRef[] {
  const c = getCase(db, caseId);
  const draft = c.drafts.find((d) => d.id === draftId);
  if (draft) toTrash(db, { kind: "draft", label: `Projekt „${draft.title}”`, caseId, demo: c.demo, draft, events: c.events.filter((e) => e.draftId === draftId).map((e) => ({ caseId, eventId: e.id })) });
  const files = draft?.files ?? [];
  c.drafts = c.drafts.filter((d) => d.id !== draftId);
  for (const e of c.events) if (e.draftId === draftId) e.draftId = undefined;
  touch(db, c);
  return files;
}

/** A new case together with its first letter, ready to send. */
export function startCase(db: Db, input: CaseInput & { draft: { title: string; body: string } & DraftMeta }): { case: Case; draft: Draft } {
  const c = createCase(db, input);
  const { title, body, ...meta } = input.draft;
  return { case: c, draft: addDraft(db, c.id, title, body, { kind: "submitted", ...meta }) };
}

/**
 * I sent a draft: it goes on the timeline as my letter (by default "letter", with the reply deadline
 * of addEvent) and the draft is marked as sent, so the case stops asking for it.
 */
export function sendDraft(db: Db, caseId: number, draftId: string, input: Omit<EventInput, "kind"> & { kind?: EventKind }): { event: CaseEvent; deadline?: Deadline } {
  const c = getCase(db, caseId);
  const draft = getDraft(c, draftId);
  if (draft.sentAt) throw new OpError(`Projekt „${draft.title}” jest już oznaczony jako wysłany ${draft.sentAt}.`);
  const kind = input.kind ?? draft.kind ?? "letter";
  if (!OUTGOING_KINDS.includes(kind)) throw new OpError("Wysłany projekt to pismo ode mnie (zgłoszenie, ponaglenie, odwołanie albo pismo).");
  const authority = input.authority ?? (input.addressee ? undefined : draft.authority);
  // The time I gave in the letter is the one to watch.
  const replyDeadline = input.replyDeadline === undefined && draft.replyDays ? { days: draft.replyDays, basis: "letter" as const, source: "termin wyznaczony w piśmie" } : input.replyDeadline;
  const res = addEvent(db, caseId, {
    ...input,
    replyDeadline,
    kind,
    title: input.title?.trim() || draft.title,
    addressee: input.addressee ?? draft.addressee,
    cc: input.cc ?? draft.cc,
    authority,
    senderId: input.senderId ?? draft.senderId,
    files: [...(draft.files ?? []).map((f) => ({ ...f })), ...(input.files ?? [])],
  });
  res.event.draftId = draft.id;
  draft.body = draft.body.replaceAll("{data}", formatLong(input.date));
  draft.sentAt = res.event.date;
  draft.sentEventId = res.event.id;
  const met = c.deadlines.find((d) => d.id === draft.meets && !d.doneAt);
  if (met) {
    met.doneAt = res.event.date;
    met.doneEventId = res.event.id;
  }
  for (const id of draft.also ?? []) if (db.cases.some((x) => x.id === id && x.stage !== "closed")) shareEvent(db, caseId, res.event.id, id, replyDeadline).event.draftId = draft.id;
  return res;
}

export type InboxInput = Omit<InboxItem, "id" | "at">;

export function addInbox(db: Db, input: InboxInput): InboxItem {
  if (!input.files.length && !input.note?.trim()) throw new OpError("Nie ma czego dodać do skrzynki.");
  const item: InboxItem = { ...input, id: nanoid(10), at: now() };
  db.inbox.push(item);
  touch(db);
  return item;
}

export function getInbox(db: Db, id: string): InboxItem {
  const item = db.inbox.find((x) => x.id === id);
  if (!item) throw new OpError("Tego nie ma już w skrzynce.", 404);
  return item;
}

/** Throws an item of the inbox away; returns its files. */
export function deleteInbox(db: Db, id: string): FileRef[] {
  const item = getInbox(db, id);
  toTrash(db, { kind: "inbox", label: `Ze skrzynki: ${inboxTitle(item)}`, inbox: item });
  takeOut(db, item);
  return item.files;
}

function takeOut(db: Db, item: InboxItem) {
  db.inbox = db.inbox.filter((x) => x !== item);
  touch(db);
}

/** Puts an item on the timeline of a case, with its files, and takes it out of the inbox. */
export function fileInbox(db: Db, id: string, caseId: number, input: EventInput): { event: CaseEvent; deadline?: Deadline } {
  const item = getInbox(db, id);
  const res = addEvent(db, caseId, { ...input, files: [...item.files, ...(input.files ?? [])] });
  takeOut(db, item);
  return res;
}

/** Starts a new case from an item: its files go with the first letter. */
export function startFromInbox(db: Db, id: string, input: Parameters<typeof startCase>[1]): { case: Case; draft: Draft } {
  const item = getInbox(db, id);
  const res = startCase(db, { ...input, draft: { ...input.draft, files: [...item.files, ...(input.draft.files ?? [])] } });
  takeOut(db, item);
  return res;
}

/** Puts the data of a backup in place of the current data. */
export function replaceData(db: Db, next: Db) {
  for (const k of Object.keys(db) as (keyof Db)[]) delete (db as Partial<Db>)[k];
  Object.assign(db, next);
  touch(db);
}

export interface RulesInput {
  title: string;
  kind: RulesKind;
  text: string;
  validFrom?: string;
  file?: FileRef;
  /** The id of the older version this one replaces. */
  replaces?: string;
}

export function addRules(db: Db, input: RulesInput): RulesDoc {
  if (!input.title.trim()) throw new OpError("Dokument musi mieć tytuł.");
  if (input.validFrom) checkDate(input.validFrom, "Obowiązuje od");
  const sections = splitSections(input.text);
  if (!sections.length) throw new OpError("Dokument nie zawiera tekstu. Skan bez warstwy tekstowej: poproś Claude'a o odczytanie go (MCP import_rules).");
  const doc: RulesDoc = {
    id: nanoid(10),
    title: input.title.trim(),
    kind: input.kind,
    validFrom: input.validFrom,
    importedAt: now(),
    file: input.file,
    sections,
  };
  if (input.replaces) {
    const old = db.rules.find((r) => r.id === input.replaces);
    if (!old) throw new OpError("Nie ma dokumentu, który ma zostać zastąpiony.", 404);
    old.supersededBy = doc.id;
  }
  db.rules.push(doc);
  touch(db);
  return doc;
}

export interface LawInput {
  title: string;
  sections: RulesSection[];
  law: LawInfo;
}

/** Saves an act from the Sejm's API. The same act again: newer articles replace the stored ones, the others stay. */
export function saveLaw(db: Db, input: LawInput): RulesDoc {
  if (!input.sections.length) throw new OpError("Nie znaleziono wskazanych artykułów.");
  const old = db.rules.find((r) => r.law?.act === input.law.act && !r.supersededBy);
  if (!old) {
    const doc: RulesDoc = { id: nanoid(10), title: input.title, kind: "law", importedAt: now(), sections: input.sections, law: input.law };
    db.rules.push(doc);
    touch(db);
    return doc;
  }
  // Articles of an older consolidated text are not mixed with a newer one.
  const fresh = new Set(input.sections.map((s) => canonRef(s.ref)));
  const kept = old.law!.text === input.law.text ? old.sections.filter((s) => !fresh.has(canonRef(s.ref))) : [];
  old.sections = [...kept, ...input.sections].sort((a, b) => canonRef(a.ref).localeCompare(canonRef(b.ref), "pl", { numeric: true }));
  old.law = { ...input.law, partial: input.law.partial && (kept.length ? old.law!.partial : true) ? true : undefined };
  old.title = input.title;
  old.importedAt = now();
  touch(db);
  return old;
}

export function deleteRules(db: Db, id: string): RulesDoc {
  const doc = db.rules.find((r) => r.id === id);
  if (!doc) throw new OpError("Nie ma takiego dokumentu.", 404);
  db.rules = db.rules.filter((r) => r.id !== id);
  for (const r of db.rules) if (r.supersededBy === id) r.supersededBy = undefined;
  touch(db);
  return doc;
}

export function setDeadlineRule(db: Db, category: Category, days: number | null, source = "") {
  db.deadlineRules = db.deadlineRules.filter((r) => r.category !== category);
  if (days !== null) {
    if (!Number.isFinite(days) || days <= 0) throw new OpError("Liczba dni musi być dodatnia.");
    db.deadlineRules.push({ category, days: Math.round(days), source: source.trim() });
  }
  touch(db);
}

type OrganRuleInput = { months?: number; days?: number; source: string } | null;

function ruleCount(r: NonNullable<OrganRuleInput>, what: string): Count & { source: string } {
  const c = countOf(r as DeadlineInput);
  if (!c || (!c.days && !c.months)) throw new OpError(`${what}: podaj liczbę dni lub miesięcy.`);
  if (!r.source?.trim()) throw new OpError(`${what}: podaj paragraf, z którego wynika termin.`);
  return { ...c, source: r.source.trim() };
}

/** Deadlines of an organ from the statute; undefined leaves a part as it is, null clears it. */
export function setOrganRule(db: Db, organ: Organ, patch: { reply?: OrganRuleInput; appeal?: OrganRuleInput }): OrganRule {
  if (!["board", "council", "assembly"].includes(organ)) throw new OpError("Nieznany organ.");
  const r: OrganRule = { ...(db.organRules.find((x) => x.organ === organ) ?? { organ }) };
  delete r.demo;
  if (patch.reply !== undefined) r.reply = patch.reply ? ruleCount(patch.reply, "Czas na odpowiedź") : undefined;
  if (patch.appeal !== undefined) r.appeal = patch.appeal ? ruleCount(patch.appeal, "Czas na odwołanie") : undefined;
  db.organRules = db.organRules.filter((x) => x.organ !== organ);
  if (r.reply || r.appeal) db.organRules.push(r);
  touch(db);
  return r;
}

/** Formal requirements of a category; without any, the rule is removed. */
export function setFilingRule(db: Db, rule: FilingRule) {
  const old = filingRule(db, rule.category);
  if (rule.template === undefined) rule = { ...rule, template: old?.template }; // left as it is; "" removes it
  const unknown = unknownFields(rule.template ?? "");
  if (unknown.length) throw new OpError(`Nieznane pola we wzorze: ${unknown.map((x) => `{${x}}`).join(", ")}. Dostępne: ${Object.keys(TEMPLATE_FIELDS).map((x) => `{${x}}`).join(", ")}.`);
  db.filingRules = db.filingRules.filter((x) => x.category !== rule.category);
  const form = rule.form?.trim() || undefined;
  const template = rule.template?.trim() || undefined;
  if (rule.memberOnly || form || template) {
    if (!rule.source?.trim()) throw new OpError("Podaj paragraf, z którego wynika wymóg.");
    db.filingRules.push({ category: rule.category, memberOnly: rule.memberOnly || undefined, form, template, source: rule.source.trim() });
  }
  touch(db);
}

/** The coop's or a person's data came later than the drafts: letters not sent yet get it in their blanks. */
function fillDrafts(db: Db) {
  for (const c of db.cases)
    for (const d of c.drafts) {
      if (d.sentAt) continue;
      const { body, senderId } = fillBlanks(scopedDb(db, c), d);
      if (body === d.body) continue;
      Object.assign(d, { body, senderId });
      touch(db, c);
    }
}

export function saveCoop(db: Db, input: Coop): Coop | undefined {
  const t = (s?: string) => s?.trim() || undefined;
  db.coop = t(input.name)
    ? { name: input.name.trim(), address: t(input.address), adminName: t(input.adminName), adminAddress: t(input.adminAddress), email: t(input.email), adminEmail: t(input.adminEmail), city: t(input.city) }
    : undefined;
  fillDrafts(db);
  touch(db);
  return db.coop;
}

export interface PersonInput {
  name?: string;
  role?: PersonRole;
  /** null clears it. */
  proxyFor?: string | null;
  proxyScope?: string | null;
  address?: string | null;
  note?: string | null;
}

/** Adds a person (without id) or changes one. */
export function savePerson(db: Db, input: PersonInput & { id?: string }): Person {
  let p = input.id ? db.people.find((x) => x.id === input.id) : undefined;
  if (input.id && !p) throw new OpError(`Nie ma osoby ${input.id}.`, 404);
  if (!p) {
    if (!input.name?.trim()) throw new OpError("Osoba musi mieć imię i nazwisko.");
    p = { id: nanoid(8), name: input.name.trim(), role: input.role ?? "other" };
    db.people.push(p);
  }
  if (input.name !== undefined) {
    if (!input.name.trim()) throw new OpError("Osoba musi mieć imię i nazwisko.");
    p.name = input.name.trim();
  }
  if (input.role !== undefined) p.role = input.role;
  if (input.proxyFor !== undefined) {
    if (input.proxyFor === p.id) throw new OpError("Osoba nie może być własnym pełnomocnikiem.");
    checkPerson(db, input.proxyFor ?? undefined);
    p.proxyFor = input.proxyFor || undefined;
  }
  if (input.proxyScope !== undefined) p.proxyScope = input.proxyScope?.trim() || undefined;
  if (input.address !== undefined) p.address = input.address?.trim() || undefined;
  if (input.note !== undefined) p.note = input.note?.trim() || undefined;
  if (p.role !== "proxy") {
    p.proxyFor = undefined;
    p.proxyScope = undefined;
  }
  fillDrafts(db);
  touch(db);
  return p;
}

/** Removes a person; letters they sent keep no sender. */
export function deletePerson(db: Db, id: string): Person {
  const p = db.people.find((x) => x.id === id);
  if (!p) throw new OpError(`Nie ma osoby ${id}.`, 404);
  db.people = db.people.filter((x) => x.id !== id);
  for (const o of db.people) if (o.proxyFor === id) o.proxyFor = undefined;
  for (const c of db.cases) for (const e of [...c.events, ...c.drafts]) if (e.senderId === id) e.senderId = undefined;
  touch(db);
  return p;
}
