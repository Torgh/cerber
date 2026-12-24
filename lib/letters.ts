/**
 * Drafts of letters put together from the case itself, without Claude: the first letter, a reminder, an answer to the
 * points the cooperative skipped, a request for the Board's decision, an appeal or complaint to the Supervisory Board.
 * Everything in them comes from the data; what is missing stays as a [placeholder] that the check before sending
 * (lib/presend.ts) points out. My notes and Claude's remarks for me never go into a letter.
 */
import { deadlineFrom, formatDate, formatLong, plCount, plDays } from "./dates";
import { replyRule } from "./filing";
import { answeredShare, caseStatus, formalIssues, promiseMoves } from "./status";
import { provisionCite, provisionText, topicByKey, type Support } from "./topics";
import { OUTGOING_KINDS, type Addressee, type Case, type CaseEvent, type Category, type Db, type Draft, type EventKind, type Person } from "./types";

export type LetterVariant = "reminder" | "missing" | "board" | "council" | "assembly" | "outside";

export const VARIANT_LABEL: Record<LetterVariant, string> = {
  reminder: "Ponaglenie, brak odpowiedzi",
  missing: "Odpowiedź na pominięte punkty",
  board: "Wniosek o stanowisko Zarządu",
  council: "Odwołanie lub skarga do Rady Nadzorczej",
  assembly: "Odwołanie do Walnego Zgromadzenia",
  outside: "Zawiadomienie organu zewnętrznego",
};

export interface LetterDraft extends Pick<Draft, "title" | "body" | "kind" | "addressee" | "authority" | "senderId"> {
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
  if (principal) lines.push(`działam jako pełnomocnik: ${principal.name}, członek Spółdzielni.`, "");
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

export interface FirstLetter {
  title: string;
  category: Category;
  addressee: Addressee;
  authority?: string;
  senderId?: string;
  facts: string;
  demands: string[];
  support: Pick<Support, "cite" | "claim">[];
  attachments?: string[];
}

export function firstLetter(db: LetterDb, f: FirstLetter): LetterDraft {
  const heading = { defect: "Zgłoszenie usterki", billing: "Reklamacja", documents: "Wniosek", complaint: "Skarga", membership: "Wniosek", other: "Wniosek" }[f.category];
  return {
    title: `${heading}: ${f.title}`,
    kind: "submitted",
    addressee: f.addressee,
    authority: f.authority,
    senderId: f.senderId,
    body: compose(db, {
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
    }),
  };
}

const ref = (e: CaseEvent) => `${formatLong(e.letterDate ?? e.date)}${e.reference ? ` (${e.reference})` : ""}`;

export interface ReplyOptions {
  variant: LetterVariant;
  senderId?: string;
  /** Indexes of the analysed points to write about; default: all not fully answered. */
  points?: number[];
  /** For "outside": the body to notify; default: the one for this kind of problem. */
  authority?: string;
  /** Days I give for the answer in this letter; without it only the rule's deadline is mentioned. */
  days?: number;
}

/** The reply a new letter answers: the last one from the cooperative. */
export const lastReply = (c: Case) => c.events.findLast((e) => e.kind === "response" && !e.authority);

/** Which letters make sense now, the best one first; none while the answer to my last letter is still due. */
export function suggestedVariants(c: Case, today: string): LetterVariant[] {
  const late = caseStatus(c, today).open.filter((s) => s.state === "late" && s.deadline.party === "coop");
  const reply = lastReply(c);
  const signer = reply?.analysis?.formal?.signer;
  const refused = reply?.analysis?.decision === "refused";
  const out: LetterVariant[] = [];
  const wrote = c.events.findLast((e) => OUTGOING_KINDS.includes(e.kind) && !e.authority);
  if (!late.length && wrote && (!reply || c.events.indexOf(wrote) > c.events.indexOf(reply))) return [];
  const reminded = late.some((s) => c.events.find((e) => e.id === s.deadline.fromEventId)?.kind === "reminder");
  if (late.length) out.push(...((reminded ? ["council", "reminder"] : ["reminder", "council"]) as LetterVariant[]));
  if (reply) {
    if (signer === "council") out.push("assembly");
    else if (signer === "board" && refused) out.push("council", "missing");
    else if (refused && signer) out.push("board", "missing");
    if ((answeredShare(reply.analysis)?.share ?? 1) < 1) out.push("missing");
    out.push(signer === "admin" || signer === "other" ? "board" : "council");
  }
  return [...new Set(out)];
}

function pointParagraphs(reply: CaseEvent, pick?: number[]): string[] {
  const all = reply.analysis?.points ?? [];
  const chosen = pick ? pick.flatMap((i) => (all[i] ? [all[i]] : [])) : all.filter((p) => p.answered !== "yes");
  return chosen.map((p, i) => {
    const own = p.reply?.trim();
    const text =
      own ??
      (p.answered === "partly" ? "odpowiedź jest niepełna. Proszę o jej uzupełnienie o konkretne ustalenia i daty." : "w piśmie brak odpowiedzi. Proszę o jednoznaczne stanowisko.");
    return `${i + 1}. ${own ? "" : `${p.point.replace(/[.:\s]+$/, "")}: `}${text}${p.basis && !text.includes(p.basis) ? ` Podstawa: ${p.basis}.` : ""}`;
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
  const reply = lastReply(c);
  const mine = c.events.findLast((e) => OUTGOING_KINDS.includes(e.kind) && !e.authority);
  const senderId = o.senderId ?? mine?.senderId;
  const sender = db.people.find((p) => p.id === senderId);
  const base = { sender, subject: c.title };
  const within = o.days ? ` w terminie ${plDays(o.days)} od otrzymania tego pisma` : "";
  const make = (title: string, kind: EventKind, addressee: Addressee, p: Omit<Parts, "sender" | "to" | "subject">): LetterDraft => ({
    title: `${title}: ${c.title}`,
    kind,
    addressee,
    senderId,
    body: compose(db, { ...base, to: addressee, ...p }),
  });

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

  if (!reply && o.variant === "missing") throw new Error("Nie ma odpowiedzi spółdzielni, do której można się odnieść.");
  const points = reply ? pointParagraphs(reply, o.points) : [];

  if (o.variant === "missing") {
    const to: Addressee = mine?.addressee && mine.addressee !== "external" ? mine.addressee : "board";
    return make("Uzupełnienie odpowiedzi", "reminder", to, {
      heading: "Wezwanie do uzupełnienia odpowiedzi",
      paragraphs: [`W odpowiedzi na Państwa pismo z ${ref(reply!)} zwracam uwagę, że nie odnosi się ono w pełni do moich żądań${mine ? ` z pisma z ${ref(mine)}` : ""}. Nadal czekam na stanowisko w następujących sprawach:`, points.join("\n") || "[wymień punkty bez odpowiedzi]"],
      demands: [`pełną odpowiedź na piśmie na powyższe punkty${within}`],
      closing: deadlineSentence(db, c.category, "reminder", to).slice(o.days ? 1 : 0),
    });
  }

  if (o.variant === "board")
    return make("Wniosek o stanowisko Zarządu", "letter", "board", {
      heading: "Wniosek o rozpatrzenie sprawy przez Zarząd",
      paragraphs: [
        ...(reply ? [`Otrzymane pismo z ${ref(reply)}${reply.analysis?.formal?.signer === "admin" ? " podpisała administracja, a nie Zarząd" : " nie rozstrzyga sprawy"}. Proszę o rozpatrzenie mojego wniosku przez Zarząd.`] : ["Proszę o rozpatrzenie mojego wniosku przez Zarząd."]),
        ...(points.length ? [`Bez pełnej odpowiedzi pozostają:\n${points.join("\n")}`] : []),
      ],
      demands: [`rozpatrzenie sprawy przez Zarząd i zawiadomienie mnie na piśmie${within}`, "w razie odmowy uzasadnienie i pouczenie o prawie odwołania do Rady Nadzorczej"],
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
      ...history(c, today),
      ...(points.length ? [`Bez pełnej odpowiedzi pozostają:\n${points.join("\n")}`] : []),
      ...(formal.length ? [`Braki formalne pisma z ${ref(reply!)}: ${formal.join(", ")}.`] : []),
    ],
    demands: [
      ...(assembly ? ["uchylenie stanowiska Rady Nadzorczej i uwzględnienie mojego wniosku"] : appeal ? ["uchylenie stanowiska Zarządu i uwzględnienie mojego wniosku"] : ["zbadanie sprawy i zobowiązanie Zarządu do udzielenia pełnej odpowiedzi"]),
      "zawiadomienie mnie na piśmie o rozstrzygnięciu wraz z uzasadnieniem",
    ],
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
