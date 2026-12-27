/**
 * Drafts of letters put together from the case itself, without Claude: the first letter, a reminder, an answer to the
 * points the cooperative skipped, a request for the Board's decision, an appeal or complaint to the Supervisory Board.
 * Everything in them comes from the data; what is missing stays as a [placeholder] that the check before sending
 * (lib/presend.ts) points out. My notes and Claude's remarks for me never go into a letter.
 */
import { deadlineFrom, formatDate, formatLong, plCount, plDays } from "./dates";
import { OpError } from "./errors";
import { excuseByKey, excuseSupport } from "./excuses";
import { bestSender, filingRule, lastReply, nextRung, replyRule } from "./filing";
import { claimTotal, costsOf, money } from "./records";
import { scopedDb } from "./scope";
import { answeredShare, askTask, caseStatus, formalIssues, promiseMoves } from "./status";
import { fillTemplate } from "./template";
import { provisionCite, provisionText, topicBasis, topicByKey, type Support } from "./topics";
import { ADDRESSEE_LABEL, OUTGOING_KINDS, type Addressee, type AnalysisPoint, type Case, type CaseEvent, type Category, type Db, type Draft, type EventKind, type ExcuseKey, type Person } from "./types";

export type LetterVariant = "reminder" | "missing" | "inquiry" | "form" | "board" | "council" | "assembly" | "outside" | "claim";

export const VARIANT_LABEL: Record<LetterVariant, string> = {
  reminder: "Ponaglenie, brak odpowiedzi",
  missing: "Odpowiedź na niezałatwione punkty",
  inquiry: "Pytanie o stan sprawy",
  form: "Wniosek na wzorze spółdzielni",
  board: "Wniosek o stanowisko Zarządu",
  council: "Odwołanie lub skarga do Rady Nadzorczej",
  assembly: "Odwołanie do Walnego Zgromadzenia",
  outside: "Zawiadomienie organu zewnętrznego",
  claim: "Wezwanie do zapłaty (koszty i szkody)",
};

export interface LetterDraft extends Pick<Draft, "title" | "body" | "kind" | "addressee" | "authority" | "cc" | "senderId" | "replyDays" | "meets" | "also" | "claim"> {
  body: string;
}

type LetterDb = Pick<Db, "coop" | "people" | "deadlineRules" | "organRules" | "filingRules" | "rules">;

/** "Statut § 23 ust. 1 – Zarząd rozpatruje…" → "Statut § 23 ust. 1": the explanation is for the app, not for a letter. */
export function shortSource(s: string): string {
  return s.split(/\s+[–—-]\s+|\s+\(|;/)[0].trim();
}

/** The letter as printed or sent on a day. */
export const letterBody = (body: string, date: string) => body.replaceAll("{data}", formatLong(date));

function recipient(db: LetterDb, to: Addressee, authority?: string): string[] {
  if (to === "external") return [authority || "[nazwa organu]", "[adres organu]"];
  const coop = db.coop?.name ?? "[nazwa spółdzielni]";
  if (to === "admin") return [db.coop?.adminName ?? "Administracja Osiedla", coop, db.coop?.adminAddress ?? db.coop?.address ?? "[adres spółdzielni]"];
  return [{ board: "Zarząd", council: "Rada Nadzorcza", assembly: "Walne Zgromadzenie" }[to], coop, db.coop?.address ?? "[adres spółdzielni]"];
}

/** Data filled in after a letter was drafted: puts it where the draft still has a blank. The rest of the text stays as it is. */
export function fillBlanks(db: Pick<Db, "coop" | "people">, d: Pick<Draft, "body" | "addressee" | "senderId">): { body: string; senderId?: string } {
  const writers = db.people.filter((p) => p.role !== "other");
  // Without a chosen sender the letter can only be from the one person who writes.
  const sender = db.people.find((p) => p.id === d.senderId) ?? (!d.senderId && writers.length === 1 ? writers[0] : undefined);
  const { coop } = db;
  const values: [string, string | undefined][] = [
    ["[imię i nazwisko]", sender?.name],
    ["[adres i kontakt]", sender?.address],
    ["[podpis]", sender?.name],
    ["[miejscowość]", coop?.city],
    ["[nazwa spółdzielni]", coop?.name],
    ["[adres spółdzielni]", (d.addressee === "admin" ? coop?.adminAddress : undefined) ?? coop?.address],
  ];
  let body = d.body;
  for (const [blank, value] of values) if (value) body = body.replaceAll(blank, () => value);
  return { body, senderId: body === d.body ? d.senderId : sender?.id };
}

interface Parts {
  sender?: Person;
  to: Addressee;
  authority?: string;
  heading: string;
  subject: string;
  paragraphs: string[];
  demands: string[];
  support?: Pick<Support, "cite" | "claim">[];
  closing: string[];
  attachments?: string[];
}

function compose(db: LetterDb, p: Parts): string {
  const principal = p.sender?.role === "proxy" ? db.people.find((x) => x.id === p.sender!.proxyFor) : undefined;
  const lines = [p.sender?.name ?? "[imię i nazwisko]", p.sender?.address ?? "[adres i kontakt]", "", `${db.coop?.city ?? "[miejscowość]"}, {data}`, "", ...recipient(db, p.to, p.authority), "", p.heading.toUpperCase(), "", `Dotyczy: ${p.subject}`, "", "Szanowni Państwo,", ""];
  if (principal) lines.push(`Działam na podstawie pełnomocnictwa. Członek Spółdzielni, którego reprezentuję: ${principal.name}.`, "");
  for (const x of p.paragraphs) lines.push(x, "");
  if (p.demands.length) lines.push("Wnoszę o:", ...p.demands.map((d, i) => `${i + 1}. ${d.replace(/[.;,\s]+$/, "")}${i === p.demands.length - 1 ? "." : ";"}`), "");
  if (p.support?.length) lines.push("Podstawa:", ...p.support.map((s) => `- ${s.cite}${s.claim ? `: ${s.claim}` : ""}`), "");
  for (const x of p.closing) lines.push(x, "");
  lines.push("Z poważaniem", p.sender?.name ?? "[podpis]");
  if (p.attachments?.length) lines.push("", "Załączniki:", ...p.attachments.map((a, i) => `${i + 1}. ${a}`));
  return lines.join("\n").replaceAll(" r..", " r.");
}

/** The sentence about the deadline of the reply – only when a rule gives one. */
function deadlineSentence(db: LetterDb, category: Category, kind: EventKind, to: Addressee): string[] {
  const r = replyRule(db, category, kind, to);
  return [r ? `Proszę o odpowiedź na piśmie. Termin: ${plCount(r)} od złożenia pisma (${shortSource(r.source)}).` : "Proszę o odpowiedź na piśmie."];
}

/** The cooperative's form with the data of the case. */
function formBody(db: LetterDb, template: string, f: { senderId?: string; subject: string; facts?: string; demands: string[] }): string {
  const p = db.people.find((x) => x.id === f.senderId);
  return fillTemplate(template, {
    nadawca: p?.name,
    adres: p?.address,
    miejscowość: db.coop?.city,
    spółdzielnia: db.coop?.name,
    "adres spółdzielni": db.coop?.address,
    sprawa: f.subject,
    opis: f.facts,
    żądania: f.demands.map((d) => d.trim()).filter(Boolean).map((d, i) => `${i + 1}. ${d}`).join("\n"),
  });
}

const CC_START = "Do wiadomości: ";

/** The letter with its last line naming who gets a copy, or without that line. */
export function withCc(body: string, cc: Addressee[] | undefined): string {
  const lines = body.split("\n");
  const kept = lines.filter((l) => !l.startsWith(CC_START));
  const bare = kept.length < lines.length ? kept.join("\n").trimEnd() : body;
  return cc?.length ? `${bare.trimEnd()}\n\n${CC_START}${cc.map((x) => ADDRESSEE_LABEL[x]).join(", ")}` : bare;
}

const GROUP_LINE = "Pismo popierają także osoby z załączonej listy podpisów.";

/** The letter with the sentence about the neighbours' signatures (above the copies), or without it. */
export function withGroup(body: string, group: boolean, cc?: Addressee[]): string {
  const lines = withCc(body, undefined).split("\n");
  const kept = lines.filter((l) => l !== GROUP_LINE);
  if (!group && kept.length === lines.length) return body;
  const bare = kept.join("\n").trimEnd();
  return withCc(group ? `${bare}\n\n${GROUP_LINE}` : bare, cc);
}

/** Copies go to organs of the cooperative other than the addressee. */
export const ccFor = (cc: Addressee[] | undefined, to: Addressee | undefined): Addressee[] => [...new Set(cc ?? [])].filter((x) => x !== to && x !== "external");

export interface FirstLetter {
  title: string;
  category: Category;
  addressee: Addressee;
  cc?: Addressee[];
  authority?: string;
  senderId?: string;
  facts: string;
  demands: string[];
  support: Pick<Support, "cite" | "claim">[];
  attachments?: string[];
}

export function firstLetter(db: LetterDb, f: FirstLetter): LetterDraft {
  db = scopedDb(db);
  const template = f.addressee === "external" ? undefined : filingRule(db, f.category)?.template;
  const heading = { defect: "Zgłoszenie usterki", billing: "Reklamacja", documents: "Wniosek", complaint: "Skarga", membership: "Wniosek", other: "Wniosek" }[f.category];
  const cc = ccFor(f.cc, f.addressee);
  const body = template ? formBody(db, template, { senderId: f.senderId, subject: f.title, facts: f.facts, demands: f.demands }) : compose(db, {
      sender: db.people.find((p) => p.id === f.senderId),
      to: f.addressee,
      authority: f.authority,
      heading,
      subject: f.title,
      paragraphs: [f.facts.trim() || "[opisz, co się dzieje, gdzie i od kiedy]"],
      demands: f.demands.map((d) => d.trim()).filter(Boolean),
      support: f.support,
      closing: deadlineSentence(db, f.category, "submitted", f.addressee),
      attachments: f.attachments,
    });
  return { title: `${heading}: ${f.title}`, kind: "submitted", addressee: f.addressee, ...(cc.length ? { cc } : {}), authority: f.authority, senderId: f.senderId, body: withCc(body, cc) };
}

const ref = (e: CaseEvent) => `${formatLong(e.letterDate ?? e.date)}${e.reference ? ` (${e.reference})` : ""}`;

export interface ReplyOptions {
  variant: LetterVariant;
  /** Who gets a copy; default: whoever got one of my last letter. */
  cc?: Addressee[];
  senderId?: string;
  /** Indexes of the analysed points to write about; default: all not fully answered. */
  points?: number[];
  /** Rules approved for a point (by its index), as cited. */
  pointBasis?: Record<number, string[]>;
  /** Provisions for the whole letter; default: those of the case's topic. */
  support?: Pick<Support, "cite" | "claim">[];
  /** Arguments of the cooperative to answer; default: those saved in the analysis. */
  excuses?: ExcuseKey[];
  /** For "outside": the body to notify; default: the one for this kind of problem. */
  authority?: string;
  /** Days I give for the answer in this letter; without it only the rule's deadline is mentioned. */
  days?: number;
  /** Other cases to take up in the same letter ("missing", "board", "council"). */
  also?: Case[];
}

/** Letters that can cover several cases. */
export const JOINT_VARIANTS: LetterVariant[] = ["missing", "board", "council"];

/** Letters in which I can set the time for the answer. */
export const DAYS_VARIANTS: LetterVariant[] = ["reminder", "missing", "inquiry", "board", "claim"];

/** Cases a letter in this one could cover too: linked by hand, or answered by the same letter. */
export function jointCases(db: Pick<Db, "cases">, c: Case): Case[] {
  const reply = lastReply(c);
  return db.cases.filter((x) => {
    if (x.id === c.id || x.stage === "closed" || !lastReply(x)) return false;
    return c.related?.includes(x.id) || (!!reply?.linkId && lastReply(x)!.linkId === reply.linkId);
  });
}

/** Provisions Cerber puts into a letter by itself: only for a topic the user has confirmed, and only those in the database. */
export function caseSupport(db: Pick<Db, "rules">, c: Case): Support[] {
  const topic = topicByKey(c.topic);
  return topic ? topicBasis(topic, scopedDb(db, c).rules).support.filter((x) => !x.optional) : [];
}

/** Which letters make sense now, the best one first; none while the answer to my last letter is still due. */
export function suggestedVariants(c: Case, today: string): LetterVariant[] {
  const late = caseStatus(c, today).open.filter((s) => s.state === "late" && s.deadline.party === "coop");
  const reply = lastReply(c);
  const signer = reply?.analysis?.formal?.signer;
  const refused = reply?.analysis?.decision === "refused";
  const next = nextRung(c);
  const out: LetterVariant[] = askTask(c, today) ? ["inquiry"] : [];
  const wrote = c.events.findLast((e) => OUTGOING_KINDS.includes(e.kind) && !e.authority);
  if (!late.length && wrote && (!reply || c.events.indexOf(wrote) > c.events.indexOf(reply))) return out;
  const reminded = late.some((s) => c.events.find((e) => e.id === s.deadline.fromEventId)?.kind === "reminder");
  if (late.length) out.push(...((reminded ? ["council", "reminder"] : ["reminder", "council"]) as LetterVariant[]));
  if (reply) {
    if (next && (signer === "council" || (refused && signer))) out.push(next);
    if ((answeredShare(reply.analysis)?.share ?? 1) < 1) out.push("missing");
    if (next) out.push(next);
  }
  return [...new Set(out)];
}

const GAP_TEXT = {
  skipped: "pismo pomija ten punkt. Proszę o jednoznaczne stanowisko.",
  refused: "Spółdzielnia odmówiła. Podtrzymuję żądanie i proszę o uzasadnienie odmowy oraz wskazanie jej podstawy.",
  undone: "z pisma nie wynika, że sprawę załatwiono. Proszę o podanie, co zrobiono i kiedy, albo terminu wykonania.",
};

/** Says no more than the analysis knows: that a point was left out only when it was marked so. */
function pointText(p: AnalysisPoint): string {
  if (p.gap) return GAP_TEXT[p.gap];
  return p.answered === "partly" ? "punkt załatwiono tylko częściowo. Proszę o konkretne ustalenia i daty." : "punkt pozostaje niezałatwiony. Proszę o jednoznaczne stanowisko i termin.";
}

function pointParagraphs(reply: CaseEvent, from: number, pick?: number[], approved: Record<number, string[]> = {}): string[] {
  const all = reply.analysis?.points ?? [];
  const chosen = (pick ?? all.flatMap((p, i) => (p.answered === "yes" ? [] : [i]))).filter((i) => all[i]);
  return chosen.map((index, i) => {
    const p = all[index];
    const own = p.reply?.trim();
    const text = own ?? pointText(p);
    const basis = [...new Set([...(p.basis ? [p.basis] : []), ...(approved[index] ?? [])])].filter((b) => !text.includes(b));
    return `${from + i + 1}. ${own ? "" : `${p.point.replace(/[.:\s]+$/, "")}: `}${text}${basis.length ? ` Podstawa: ${basis.join("; ")}.` : ""}`;
  });
}

/** What went wrong so far, for a complaint: letters, lateness, moved promises, formal shortcomings. */
function history(c: Case, today: string): string[] {
  const lines = c.events
    .filter((e) => (OUTGOING_KINDS.includes(e.kind) || e.kind === "response") && !e.authority)
    .map((e) => `- ${formatDate(e.letterDate ?? e.date)}: ${e.kind === "response" ? "pismo Spółdzielni" : { submitted: "zgłoszenie", reminder: "ponaglenie", appeal: "odwołanie", letter: "pismo do Spółdzielni" }[e.kind as "letter"]}${e.reference ? ` (${e.reference})` : ""}`);
  const out = lines.length ? [`Przebieg sprawy:\n${lines.join("\n")}`] : [];
  for (const s of caseStatus(c, today).open)
    if (s.state === "late" && s.deadline.party === "coop" && !s.deadline.authority)
      out.push(
        s.deadline.type === "reply"
          ? `Termin odpowiedzi upłynął ${formatLong(s.deadline.due)}${s.deadline.source ? ` (${shortSource(s.deadline.source)})` : ""}. Do dziś odpowiedź nie wpłynęła.`
          : `Spółdzielnia nie dotrzymała zapowiedzi: ${s.deadline.label}, termin ${formatLong(s.deadline.due)}.`,
      );
  for (const d of c.deadlines) {
    const m = promiseMoves(d);
    if (d.party === "coop" && d.type === "task" && m.moved) out.push(`Zapowiedź „${d.label}” była przesuwana: ${m.dates.map(formatDate).join(", ")}.`);
  }
  return out;
}

export function replyLetter(db: LetterDb, c: Case, today: string, o: ReplyOptions): LetterDraft {
  db = scopedDb(db, c);
  const reply = lastReply(c);
  const mine = c.events.findLast((e) => OUTGOING_KINDS.includes(e.kind) && !e.authority);
  const senderId = o.senderId ?? bestSender(db, c);
  const sender = db.people.find((p) => p.id === senderId);
  const also = JOINT_VARIANTS.includes(o.variant) ? (o.also ?? []).filter((x) => lastReply(x)) : [];
  const cases = [c, ...also];
  const base = { sender, subject: cases.map((x) => x.title).join("; ") };
  // An organ's own time for an appeal comes from the statute; mine counts only where the letter names it.
  if (!DAYS_VARIANTS.includes(o.variant)) o = { ...o, days: undefined };
  const within = o.days ? ` w terminie ${plDays(o.days)} od otrzymania tego pisma` : "";
  const copies = (to: Addressee) => ccFor(o.cc ?? mine?.cc, to);
  const make = (title: string, kind: EventKind, addressee: Addressee, p: Omit<Parts, "sender" | "to" | "subject">): LetterDraft => ({
    ...(copies(addressee).length ? { cc: copies(addressee) } : {}),
    title: `${title}: ${cases.map((x) => x.title).join(" / ")}`,
    kind,
    addressee,
    senderId,
    ...(o.days ? { replyDays: o.days } : {}),
    ...(also.length ? { also: also.map((x) => x.id) } : {}),
    body: withCc(compose(db, { ...base, to: addressee, ...p }), copies(addressee)),
  });
  const seen = new Set<string>();
  const support = [...(o.support ?? cases.flatMap((x) => caseSupport(db, x)))];
  const excuses = (o.excuses ?? reply?.analysis?.excuses ?? []).map(excuseByKey);
  for (const x of excuses) support.push(...excuseSupport(x, c.category, db));
  const cited = support.filter((x) => !seen.has(x.cite) && seen.add(x.cite));

  if (o.variant === "reminder") {
    const late = caseStatus(c, today).open.find((s) => s.state === "late" && s.deadline.party === "coop" && s.deadline.type === "reply");
    const promise = caseStatus(c, today).open.find((s) => s.state === "late" && s.deadline.party === "coop" && s.deadline.type === "task");
    const letter = c.events.find((e) => e.id === late?.deadline.fromEventId) ?? mine;
    const paragraphs: string[] = [];
    if (late || !promise) {
      paragraphs.push(`Przypominam o swoim piśmie z ${letter ? ref(letter) : "[data pisma]"}.`);
      if (late) paragraphs.push(`Termin odpowiedzi upłynął ${formatLong(late.deadline.due)}${late.deadline.source ? ` (${shortSource(late.deadline.source)})` : ""}. Do dziś odpowiedź nie wpłynęła.`);
    } else paragraphs.push(`Zapowiedzieli Państwo: ${promise.deadline.label}, z terminem ${formatLong(promise.deadline.due)}${promise.deadline.source ? ` (${promise.deadline.source})` : ""}. Termin minął, a ja nie mam informacji o wykonaniu.`);
    const council = replyRule(db, c.category, "appeal", "council");
    const to = letter?.addressee && letter.addressee !== "external" ? letter.addressee : "board";
    return make("Ponaglenie", "reminder", to, {
      heading: "Ponaglenie",
      paragraphs,
      demands: [late || !promise ? `odpowiedź na piśmie na wszystkie punkty mojego pisma${within}` : `informację na piśmie, czy i kiedy zapowiedź zostanie wykonana${within}`, "podanie terminu załatwienia sprawy"],
      support: cited,
      closing: council && to !== "council" && to !== "assembly" ? [`W razie dalszego braku odpowiedzi skieruję sprawę do Rady Nadzorczej (${shortSource(council.source)}).`] : [],
    });
  }

  if (o.variant === "outside") {
    const outside = topicByKey(c.topic)?.outside;
    const authority = o.authority?.trim() || outside?.name;
    const basis = outside?.basis && (!o.authority || o.authority === outside.name) && provisionText(outside.basis, db.rules) ? outside.basis : undefined;
    return {
      title: `Zawiadomienie: ${c.title}`,
      kind: "letter",
      addressee: "external",
      authority,
      senderId,
      body: compose(db, {
        ...base,
        to: "external",
        authority,
        heading: "Zawiadomienie",
        paragraphs: [c.description?.trim() || "[opisz, co się dzieje, gdzie i od kiedy]", `Nieruchomością zarządza ${db.coop?.name ?? "[nazwa spółdzielni]"}. Zgłoszenia do Spółdzielni nie przyniosły rozwiązania.`, ...history(c, today)],
        demands: ["podjęcie czynności należących do właściwości organu", "zawiadomienie mnie na piśmie o sposobie załatwienia sprawy"],
        support: basis && [{ cite: provisionCite(basis), claim: basis.claim }],
        closing: [],
        attachments: ["kopie dotychczasowej korespondencji ze Spółdzielnią"],
      }),
    };
  }

  if (o.variant === "claim") {
    const costs = costsOf(c);
    const line = (x: (typeof costs)[number]) => `- ${formatDate(x.date)}, ${x.label}: ${money(x.amount)}`;
    const spent = costs.filter((x) => x.kind !== "paid").map(line);
    const paid = costs.filter((x) => x.kind === "paid").map(line);
    const total = claimTotal(c);
    const sum = total > 0 ? money(total) : "[kwota]";
    return {
      ...make("Wezwanie do zapłaty", "letter", "board", {
        heading: "Wezwanie do zapłaty",
        paragraphs: [
          c.description?.trim() || "[opisz, co się stało, gdzie i kiedy]",
          `W związku z tą sprawą poniesiono koszty i szkody:\n${spent.join("\n") || "[wymień koszty i szkody z kwotami]"}`,
          ...(paid.length ? [`Dotychczas zwrócono:\n${paid.join("\n")}`] : []),
          `Do zapłaty pozostaje ${sum}.`,
          "[napisz, dlaczego odpowiada za to Spółdzielnia]",
        ],
        demands: [`zapłatę ${sum}${within} na rachunek [numer rachunku]`, "w razie odmowy pisemne stanowisko z uzasadnieniem oraz podanie ubezpieczyciela i numeru polisy Spółdzielni"],
        support: cited,
        closing: [],
        ...(costs.some((x) => x.file && x.kind !== "paid") ? { attachments: ["kopie rachunków i wycen"] } : {}),
      }),
      claim: true,
    };
  }

  if (o.variant === "inquiry") {
    const task = askTask(c, today);
    const about = task && /^\s*(?:zapyta\S*|spyta\S*)\s+o\s+(.+)$/i.exec(task.label)?.[1];
    // One letter instead of two: the question, and what the last reply left open.
    const open = reply ? pointParagraphs(reply, 0, o.points, o.pointBasis) : [];
    const l = make("Pytanie o stan sprawy", "letter", mine?.addressee && mine.addressee !== "external" ? mine.addressee : "board", {
      heading: "Wniosek o informację",
      paragraphs: [`${about ? `Pytam o ${about.replace(/[.\s]+$/, "")}.` : "Pytam o: [napisz, o co pytasz]."}${reply ? ` Nawiązuję do Państwa pisma z ${ref(reply)}.` : ""}`, ...(open.length ? [`W tym piśmie otwarte pozostają też sprawy:\n${open.join("\n")}`] : [])],
      demands: [`pisemną informację, co zrobiono w tej sprawie, z datami i sygnaturami pism${within}`, ...(open.length ? ["odpowiedź na piśmie na każdy z powyższych punktów"] : []), "podanie przewidywanego terminu jej zakończenia"],
      closing: deadlineSentence(db, c.category, "letter", "board").slice(o.days ? 1 : 0),
    });
    return task ? { ...l, meets: task.id } : l;
  }

  if (o.variant === "form") {
    const template = filingRule(db, c.category)?.template;
    if (!template) throw new OpError("Nie zapisano wzoru dla tej kategorii. Dodasz go w Regulaminach, w wymogach formalnych.");
    const open = (reply?.analysis?.points ?? []).filter((p, i) => (o.points ? o.points.includes(i) : p.answered !== "yes")).map((p) => p.point);
    return { ...make("Wniosek", "letter", "board", { heading: "", paragraphs: [], demands: [], closing: [] }), body: formBody(db, template, { senderId, subject: c.title, facts: c.description, demands: open }) };
  }

  if (!reply && o.variant === "missing") throw new OpError("Nie ma odpowiedzi spółdzielni, do której można się odnieść.");
  // The points of every case, numbered through the whole letter.
  let n = 0;
  const groups = cases.flatMap((x, i) => {
    const e = lastReply(x);
    const lines = e ? pointParagraphs(e, n, i ? undefined : o.points, i ? undefined : o.pointBasis) : [];
    n += lines.length;
    return lines.length ? [also.length ? `Sprawa „${x.title}”:\n${lines.join("\n")}` : lines.join("\n")] : [];
  });
  const points = groups.join("\n\n");
  const answers = excuses.length ? [`Odnoszę się do argumentów Spółdzielni:\n${excuses.map((x) => `- ${x.text}`).join("\n")}`] : [];
  const asks = excuses.map((x) => x.demand);
  const refs = [...new Set(cases.flatMap((x) => lastReply(x) ?? []).map(ref))];

  if (o.variant === "missing") {
    const to: Addressee = mine?.addressee && mine.addressee !== "external" ? mine.addressee : "board";
    const due = c.deadlines.find((d) => d.type === "reply" && d.party === "coop" && d.fromEventId === mine?.id && d.due < today);
    return make("Uzupełnienie odpowiedzi", "reminder", to, {
      heading: "Wezwanie do uzupełnienia odpowiedzi",
      paragraphs: [
        `W odpowiedzi na Państwa ${refs.length > 1 ? "pisma" : "pismo"} z ${refs.join(" oraz z ")} zwracam uwagę, że nie ${refs.length > 1 ? "załatwiają one" : "załatwia ono"} w pełni moich żądań${mine && !also.length ? ` z pisma z ${ref(mine)}` : ""}. Otwarte pozostają sprawy:`,
        points || "[wymień niezałatwione punkty]",
        ...answers,
      ],
      demands: [`pełną odpowiedź na piśmie na powyższe punkty${within}`, ...asks],
      support: cited,
      // The time for the answer has already run once: the letter does not offer the whole of it again.
      closing: o.days ? [] : [`Proszę o uzupełnienie odpowiedzi na piśmie bez zbędnej zwłoki.${due ? ` Termin na pełną odpowiedź upłynął ${formatLong(due.due)}${due.source ? ` (${shortSource(due.source)})` : ""}.` : ""}`],
    });
  }

  if (o.variant === "board")
    return make("Wniosek o stanowisko Zarządu", "letter", "board", {
      heading: "Wniosek o rozpatrzenie sprawy przez Zarząd",
      paragraphs: [
        ...(reply ? [`Otrzymane pismo z ${ref(reply)}${reply.analysis?.formal?.signer === "admin" ? " podpisała administracja, a nie Zarząd" : " nie załatwia sprawy w całości"}. Proszę o rozpatrzenie mojego wniosku przez Zarząd.`] : ["Proszę o rozpatrzenie mojego wniosku przez Zarząd."]),
        ...(points ? [`Niezałatwione pozostają:\n${points}`] : []),
        ...answers,
      ],
      demands: [`rozpatrzenie sprawy przez Zarząd i zawiadomienie mnie na piśmie${within}`, "w razie odmowy uzasadnienie i pouczenie o prawie odwołania do Rady Nadzorczej", ...asks],
      support: cited,
      closing: deadlineSentence(db, c.category, "letter", "board").slice(o.days ? 1 : 0),
    });

  // An appeal is from a decision of the Board (or, to the General Meeting, of the Supervisory Board); else it is a complaint.
  const assembly = o.variant === "assembly";
  const a = reply?.analysis;
  // To the General Meeting only a letter signed by the Supervisory Board counts as its position.
  const contested = assembly && a?.formal?.signer !== "council" ? undefined : reply;
  const appeal = (a?.decision === "refused" || a?.decision === "partly") && a.formal?.signer === (assembly ? "council" : "board");
  const formal = reply ? formalIssues(a) : [];
  const noun = appeal || assembly ? "Odwołanie" : "Skarga";
  return make(noun, "appeal", assembly ? "assembly" : "council", {
    heading: appeal || assembly ? `Odwołanie od stanowiska ${assembly ? "Rady Nadzorczej" : "Zarządu"}` : "Skarga na sposób załatwienia sprawy",
    paragraphs: [
      ...(appeal || assembly ? [`Odwołuję się od stanowiska ${assembly ? "Rady Nadzorczej" : "Zarządu"} z ${contested ? ref(contested) : "[data pisma]"}, otrzymanego ${contested ? formatLong(contested.date) : "[data otrzymania]"}.`] : ["Składam skargę na sposób załatwienia mojej sprawy."]),
      ...cases.flatMap((x) => history(x, today).map((h, i) => (also.length && !i ? `Sprawa „${x.title}”. ${h}` : h))),
      ...(points ? [`Niezałatwione pozostają:\n${points}`] : []),
      ...answers,
      ...(formal.length ? [`Braki formalne pisma z ${ref(reply!)}: ${formal.join(", ")}.`] : []),
    ],
    demands: [
      ...(assembly ? ["uchylenie stanowiska Rady Nadzorczej i uwzględnienie mojego wniosku"] : appeal ? ["uchylenie stanowiska Zarządu i uwzględnienie mojego wniosku"] : ["zbadanie sprawy i zobowiązanie Zarządu do udzielenia pełnej odpowiedzi"]),
      "zawiadomienie mnie na piśmie o rozstrzygnięciu wraz z uzasadnieniem",
      ...asks,
    ],
    support: cited,
    closing: deadlineSentence(db, c.category, "appeal", assembly ? "assembly" : "council"),
    attachments: ["kopie dotychczasowej korespondencji", "zestawienie przebiegu sprawy"],
  });
}

/** The command for Claude when the letter needs more than the case data. */
export function askClaude(c: Case, variant: LetterVariant): string {
  return `Przygotuj w Cerberze pismo „${VARIANT_LABEL[variant]}” w sprawie #${c.id}. Zacznij od suggest_reply, sprawdź przepisy w bazie i zapisz projekt save_draft.`;
}

/** The last day to appeal, when a rule gives one. */
export function appealDue(db: Pick<Db, "organRules">, organ: "board" | "council", received: string): string | undefined {
  const r = db.organRules.find((x) => x.organ === organ)?.appeal;
  return r && deadlineFrom(received, r.days, r.months);
}
