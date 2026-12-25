/** The one thing to do now in a case: shown on the case's card and on the "Na dziś" screen. */
import { formatDate, plDays } from "./dates";
import { ACTION_FLAGS, answeredShare, askTask, unansweredReply, unproven, type CaseStatus } from "./status";
import type { LetterVariant } from "./letters";
import { organOf } from "./filing";
import { ADDRESSEE_LABEL, OUTGOING_KINDS, type Case, type DeadlineRule, type EventKind, type Stage } from "./types";

export type StepAction = { label: string } & (
  | { type: "ask"; command: string }
  | { type: "open-draft"; draftId: string }
  | { type: "event"; kind?: EventKind; draftId?: string }
  | { type: "deadline"; deadlineId?: string }
  | { type: "done"; deadlineId: string }
  | { type: "compose"; variant: LetterVariant }
  | { type: "assess"; eventId: string }
  | { type: "accept"; eventId: string }
  | { type: "stage"; stage: Stage }
  | { type: "inbox"; itemId: string }
  | { type: "edit-case" }
  | { type: "open-case" }
);

/** Steps that change nothing by themselves: they open a draft or a form, so they can be started from another screen. */
export const opensForm = (a: StepAction) => ["open-draft", "compose", "event", "deadline", "assess", "edit-case"].includes(a.type);

export interface Step {
  tone: "late" | "normal";
  kicker: string;
  title: string;
  text: string;
  primary: StepAction;
  secondary?: StepAction;
}

/** Is there something for the user to do here: the same answer for the menu, the list and "Na dziś". */
export const needsAction = (c: Case, st: CaseStatus) => st.flags.some((f) => f === "my-soon" || ACTION_FLAGS.includes(f)) && nextStep(c, st) !== null;

const ask = (command: string): StepAction => ({ type: "ask", label: "Kopiuj polecenie dla Claude", command });

export function nextStep(c: Case, st: CaseStatus, rule?: DeadlineRule): Step | null {
  if (c.stage === "closed") {
    const reply = st.flags.includes("late-reply") ? c.events.find((e) => e.id === c.lateReply) : undefined;
    if (!reply) return null;
    return {
      tone: "normal",
      kicker: "Zamknięta sprawa",
      title: "Przyszła nowa odpowiedź",
      text: `„${reply.title}” z ${formatDate(reply.date)} dodano po zamknięciu sprawy. Jeśli coś zmienia, otwórz sprawę ponownie. Wynik ustawisz wtedy od nowa.`,
      primary: { type: "stage", label: "Otwórz ponownie", stage: "answered" },
      secondary: { type: "stage", label: "Zostaw zamkniętą", stage: "closed" },
    };
  }
  const lateCoop = st.open.find((s) => s.state === "late" && s.deadline.party === "coop" && !s.chased);
  const lateMine = st.open.find((s) => s.state === "late" && s.deadline.party === "me");
  const soonMine = st.open.find((s) => s.state === "soon" && s.deadline.party === "me");
  const unsent = st.unsent[st.unsent.length - 1];

  if (lateCoop) {
    const { due, source, type, authority, fromEventId } = lateCoop.deadline;
    const letter = c.events.find((e) => e.id === fromEventId);
    // A reminder that was ignored too: time for the Supervisory Board, not for another reminder.
    const again = type === "reply" && !authority && letter?.kind === "reminder";
    return {
      tone: "late",
      kicker: "Następny krok",
      title: unsent ? "Wyślij projekt pisma" : again ? "Skarga do Rady Nadzorczej" : "Wyślij ponaglenie",
      text: `${authority ?? "Spółdzielnia"}: termin minął ${formatDate(due)}${source ? ` (${source})` : ""}. ${unsent ? `${unsent.auto ? "Cerber przygotował projekt" : "Projekt"} „${unsent.title}”${unsent.auto ? ". Sprawdź go i wyślij." : " czeka na wysłanie."}` : again ? "Ponaglenie zostało bez odpowiedzi." : "Cerber przygotuje projekt ponaglenia."}`,
      primary: unsent ? { type: "open-draft", label: "Otwórz projekt", draftId: unsent.id } : { type: "compose", label: again ? "Przygotuj skargę" : "Przygotuj ponaglenie", variant: again ? "council" : "reminder" },
      secondary: { type: "event", label: "Oznacz jako wysłane", kind: unsent?.kind ?? (again ? "appeal" : "reminder"), draftId: unsent?.id },
    };
  }
  const mine = lateMine ?? soonMine;
  // askTask looks at the date itself; this one is known to be close or past.
  if (mine && askTask({ ...c, deadlines: [mine.deadline] }, mine.deadline.due)) {
    const { id, label, due } = mine.deadline;
    const draft = st.unsent.find((d) => d.meets === id);
    return {
      tone: lateMine ? "late" : "normal",
      kicker: "Twój termin",
      title: label,
      text: `${lateMine ? "Minął" : "Mija"} ${formatDate(due)}. ${draft ? `Projekt „${draft.title}” czeka na wysłanie.` : "Cerber ułoży pytanie do Spółdzielni; wysłanie go spełni ten termin."}`,
      primary: draft ? { type: "open-draft", label: "Otwórz projekt", draftId: draft.id } : { type: "compose", label: "Przygotuj pismo", variant: "inquiry" },
      secondary: { type: "done", label: "Zrobione", deadlineId: id },
    };
  }
  if (mine) {
    const { id, label, due, source, appeal, fromEventId } = mine.deadline;
    const fromCouncil = c.events.find((e) => e.id === fromEventId)?.analysis?.formal?.signer === "council";
    return {
      tone: lateMine ? "late" : "normal",
      kicker: "Twój termin",
      title: label,
      text: `${lateMine ? "Minął" : "Mija"} ${formatDate(due)}${source ? ` · ${source}` : ""}.`,
      primary: appeal ? (unsent ? { type: "open-draft", label: "Otwórz projekt", draftId: unsent.id } : { type: "compose", label: "Przygotuj odwołanie", variant: fromCouncil ? "assembly" : "council" }) : { type: "done", label: "Zrobione", deadlineId: id },
      secondary: { type: "deadline", label: "Szczegóły", deadlineId: id },
    };
  }
  if (st.toAnalyze.length)
    return {
      tone: "normal",
      kicker: "Następny krok",
      title: "Przeczytaj odpowiedź",
      text: "Zaznacz, co odpowiedź załatwia, kto ją podpisał i co obiecuje. Możesz też zlecić to Claude: przeczyta skan i sprawdzi go z regulaminem.",
      primary: { type: "assess", label: "Oceń odpowiedź", eventId: st.toAnalyze.at(-1)! },
      secondary: ask(`Przeanalizuj odpowiedź spółdzielni w sprawie #${c.id} (Cerber).`),
    };
  if (st.flags.includes("no-deadline")) {
    // The category rule is about letters to the administration and the Board only.
    const letter = c.events.findLast((e) => OUTGOING_KINDS.includes(e.kind));
    const to = letter && organOf(letter.kind, letter.addressee);
    const other = to === "council" || to === "assembly" || to === "external";
    return {
      tone: "normal",
      kicker: "Brakuje terminu",
      title: "Ustaw termin odpowiedzi",
      text: other
        ? `Adresat: ${letter!.authority ?? ADDRESSEE_LABEL[to]}. Termin dla zgłoszeń do Zarządu tu nie obowiązuje – ustaw właściwy ręcznie${to === "external" ? "" : " albo zapisz regułę w Regulaminach"}.`
        : rule ? `Regulamin: ${plDays(rule.days)} (${rule.source}).` : "Regulamin nie podaje terminu dla tej kategorii – ustaw go ręcznie albo poproś Claude o sprawdzenie.",
      primary: { type: "deadline", label: "Ustaw termin" },
    };
  }
  // Cerber prepared it for a missed deadline, and that deadline is settled now.
  if (unsent?.auto && !st.open.some((s) => s.deadline.id === unsent.auto && s.state === "late"))
    return {
      tone: "normal",
      kicker: "Projekt czeka",
      title: "Sprawdź, czy pismo jest jeszcze potrzebne",
      text: `„${unsent.title}” Cerber przygotował po przekroczonym terminie, który jest już załatwiony. Popraw projekt albo go usuń.`,
      primary: { type: "open-draft", label: "Otwórz projekt", draftId: unsent.id },
      secondary: { type: "event", label: "Oznacz jako wysłane", draftId: unsent.id },
    };
  if (unsent)
    return {
      tone: "normal",
      kicker: "Projekt czeka",
      title: "Wyślij projekt pisma",
      text: `„${unsent.title}” (${formatDate(unsent.at.slice(0, 10))}). Gdy go złożysz lub wyślesz, zaznacz to – pismo trafi na oś czasu z terminem odpowiedzi.`,
      primary: { type: "open-draft", label: "Otwórz projekt", draftId: unsent.id },
      secondary: { type: "event", label: "Oznacz jako wysłane", draftId: unsent.id },
    };
  if (st.flags.includes("incomplete")) {
    const reply = unansweredReply(c)!;
    const sh = answeredShare(reply.analysis)!;
    const promise = st.open.find((s) => s.deadline.party === "coop" && s.deadline.type === "task" && s.left >= 0)?.deadline;
    const compose: StepAction = { type: "compose", label: "Przygotuj odpowiedź", variant: "missing" };
    const wait: StepAction = { type: "accept", label: "Na razie czekam", eventId: reply.id };
    if (promise)
      return {
        tone: "normal",
        kicker: "Niepełna odpowiedź",
        title: `Załatwiono ${sh.answered} z ${sh.total} punktów`,
        text: `Spółdzielnia zapowiada: ${promise.label}, do ${formatDate(promise.due)}. ${c.urgent ? "Sprawa jest pilna, więc lepiej od razu upomnieć się o resztę." : "Możesz na to poczekać albo już teraz upomnieć się o resztę. Gdy termin minie, Cerber przygotuje ponaglenie."}${reply.analysis?.nextStep ? ` ${reply.analysis.nextStep}` : ""}`,
        primary: c.urgent ? compose : wait,
        secondary: c.urgent ? wait : compose,
      };
    return {
      tone: "normal",
      kicker: "Niepełna odpowiedź",
      title: `Załatwiono ${sh.answered} z ${sh.total} punktów`,
      text: `Odpowiedź z ${formatDate(reply.date)} przyszła, ale nie załatwia większości Twoich punktów.${reply.analysis?.nextStep ? ` ${reply.analysis.nextStep}` : ""}`,
      primary: compose,
      secondary: st.next ? wait : { type: "edit-case", label: "Zamknij sprawę" },
    };
  }
  if (c.stage === "draft")
    return {
      tone: "normal",
      kicker: st.idleDays ? `Niezłożone od ${plDays(st.idleDays)}` : "Następny krok",
      title: "Złóż pismo",
      text: `${st.idleDays ? "Sprawa jest zapisana, ale nic nie poszło do spółdzielni. " : ""}Dodaj zgłoszenie z datą złożenia lub doręczenia – od niej liczy się termin odpowiedzi.`,
      primary: { type: "event", label: "Dodaj zgłoszenie", kind: "submitted" },
    };

  const advice = [...c.events].reverse().find((e) => e.analysis?.nextStep)?.analysis?.nextStep;
  // While a deadline is still running the case is not finished, even after a reply.
  if (st.next) {
    const { id, label, due, party } = st.next.deadline;
    const left = st.next.left === 0 ? "Termin mija dziś" : `Zostało ${plDays(st.next.left)}`;
    if (party === "me")
      return {
        tone: "normal",
        kicker: "Twój termin",
        title: label,
        text: `${left} – do ${formatDate(due)}.`,
        primary: { type: "done", label: "Zrobione", deadlineId: id },
        secondary: { type: "deadline", label: "Szczegóły", deadlineId: id },
      };
    const answered = c.stage === "answered";
    return {
      tone: "normal",
      kicker: "Czekamy",
      title: left,
      text: `${label} – do ${formatDate(due)}.${unproven(c).length ? " Brak potwierdzenia złożenia pisma: dołącz skan z pieczątką, potwierdzenie nadania albo wysłany e-mail." : ""}${answered && advice ? `\n${advice}` : ""}`,
      primary: { type: "event", label: "Wgraj odpowiedź", kind: "response" },
      secondary: answered ? { type: "event", label: "Nowe pismo", kind: "letter" } : undefined,
    };
  }
  if (c.stage === "answered") {
    const close: StepAction = { type: "edit-case", label: "Zamknij sprawę" };
    const write: StepAction = { type: "event", label: "Nowe pismo", kind: "letter" };
    return {
      tone: "normal",
      kicker: st.idleDays ? `Bez ruchu od ${plDays(st.idleDays)}` : "Po odpowiedzi",
      title: advice ? "Zdecyduj o dalszym kroku" : "Sprawa załatwiona?",
      text: advice ?? "Zamknij sprawę albo dodaj kolejne pismo.",
      primary: advice ? write : close,
      secondary: advice ? close : write,
    };
  }
  return null;
}
