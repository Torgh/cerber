/** The one thing to do now in a case: shown on the case's card and on the "Na dziś" screen. */
import { formatDate, plDays } from "./dates";
import { answeredShare, type CaseStatus } from "./status";
import type { Case, DeadlineRule, EventKind } from "./types";

export type StepAction = { label: string } & (
  | { type: "ask"; command: string }
  | { type: "open-draft"; draftId: string }
  | { type: "event"; kind?: EventKind; draftId?: string }
  | { type: "deadline"; deadlineId?: string }
  | { type: "done"; deadlineId: string }
  | { type: "edit-case" }
  | { type: "open-case" }
);

export interface Step {
  tone: "late" | "normal";
  kicker: string;
  title: string;
  text: string;
  primary: StepAction;
  secondary?: StepAction;
}

const ask = (command: string): StepAction => ({ type: "ask", label: "Kopiuj polecenie dla Claude", command });

export function nextStep(c: Case, st: CaseStatus, rule?: DeadlineRule): Step | null {
  if (c.stage === "closed") return null;
  const lateCoop = st.open.find((s) => s.state === "late" && s.deadline.party === "coop");
  const lateMine = st.open.find((s) => s.state === "late" && s.deadline.party === "me");
  const soonMine = st.open.find((s) => s.state === "soon" && s.deadline.party === "me");
  const unsent = st.unsent[st.unsent.length - 1];

  if (lateCoop) {
    const { due, source } = lateCoop.deadline;
    return {
      tone: "late",
      kicker: "Następny krok",
      title: "Wyślij ponaglenie",
      text: `Spółdzielnia miała czas do ${formatDate(due)}${source ? ` (${source})` : ""}. ${unsent ? `Projekt „${unsent.title}” czeka na wysłanie.` : "Claude przygotuje projekt ponaglenia."}`,
      primary: unsent ? { type: "open-draft", label: "Otwórz projekt", draftId: unsent.id } : ask(`Przygotuj ponaglenie w sprawie #${c.id} (Cerber).`),
      secondary: { type: "event", label: "Wysłane", kind: "reminder", draftId: unsent?.id },
    };
  }
  const mine = lateMine ?? soonMine;
  if (mine) {
    const { id, label, due, source } = mine.deadline;
    return {
      tone: lateMine ? "late" : "normal",
      kicker: "Twój termin",
      title: label,
      text: `${lateMine ? "Minął" : "Mija"} ${formatDate(due)}${source ? ` · ${source}` : ""}.`,
      primary: { type: "done", label: "Zrobione", deadlineId: id },
      secondary: { type: "deadline", label: "Szczegóły", deadlineId: id },
    };
  }
  if (st.toAnalyze.length)
    return {
      tone: "normal",
      kicker: "Następny krok",
      title: "Przeanalizuj odpowiedź",
      text: "Claude przeczyta skan, sprawdzi go z regulaminem i wyłapie zobowiązania z datami.",
      primary: ask(`Przeanalizuj odpowiedź spółdzielni w sprawie #${c.id} (Cerber).`),
    };
  if (st.flags.includes("no-deadline"))
    return {
      tone: "normal",
      kicker: "Brakuje terminu",
      title: "Ustaw termin odpowiedzi",
      text: rule ? `Regulamin: ${plDays(rule.days)} (${rule.source}).` : "Regulamin nie podaje terminu dla tej kategorii – ustaw go ręcznie albo poproś Claude o sprawdzenie.",
      primary: { type: "deadline", label: "Ustaw termin" },
    };
  if (unsent)
    return {
      tone: "normal",
      kicker: "Projekt czeka",
      title: "Wyślij projekt pisma",
      text: `„${unsent.title}” (${formatDate(unsent.at.slice(0, 10))}). Gdy go złożysz lub wyślesz, zaznacz to – pismo trafi na oś czasu z terminem odpowiedzi.`,
      primary: { type: "open-draft", label: "Otwórz projekt", draftId: unsent.id },
      secondary: { type: "event", label: "Wysłane", draftId: unsent.id },
    };
  if (st.flags.includes("incomplete")) {
    const reply = [...c.events].reverse().find((e) => e.kind === "response")!;
    const sh = answeredShare(reply.analysis)!;
    return {
      tone: "normal",
      kicker: "Niepełna odpowiedź",
      title: `Załatwiono ${sh.answered} z ${sh.total} punktów`,
      text: `Odpowiedź z ${formatDate(reply.date)} przyszła, ale pomija większość Twoich punktów.${reply.analysis?.nextStep ? ` ${reply.analysis.nextStep}` : ""}`,
      primary: ask(`Przygotuj ponaglenie w sprawie #${c.id} (Cerber) o punkty, na które spółdzielnia nie odpowiedziała.`),
      secondary: { type: "edit-case", label: "Zamknij sprawę" },
    };
  }
  if (c.stage === "draft")
    return {
      tone: "normal",
      kicker: "Następny krok",
      title: "Złóż pismo",
      text: "Dodaj zgłoszenie z datą złożenia lub doręczenia – od niej liczy się termin odpowiedzi.",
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
      text: `${label} – do ${formatDate(due)}.${answered && advice ? `\n${advice}` : ""}`,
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
