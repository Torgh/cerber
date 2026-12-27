"use client";
import { formatDate, plDays, plural } from "@/lib/dates";
import { needsAction, nextStep, opensForm, type Step, type StepAction } from "@/lib/nextStep";
import { scopedDb } from "@/lib/scope";
import type { CaseStatus } from "@/lib/status";
import type { Case } from "@/lib/types";
import type { AppState } from "./App";
import { CaseLink } from "./CaseLink";
import { InboxPanel } from "./InboxPanel";
import { SetupCard } from "./SetupCard";
import { StepCard, useCopy } from "./StepCard";

const MAX_DEADLINES = 8;

const OPEN_CASE: StepAction = { type: "open-case", label: "Przejdź do sprawy" };

/** From here a step can copy a command or open its draft or form. What saves at once waits until the case is seen. */
function short(step: Step): Step {
  return step.primary.type === "ask" || opensForm(step.primary) ? { ...step, secondary: OPEN_CASE } : { ...step, primary: OPEN_CASE, secondary: undefined };
}

/** The start screen: the next step of every case that needs one, and the nearest deadlines of all cases. */
export default function TodayView({
  app,
  rows,
  onNew,
  onStart,
  onList,
  demo,
  dropDemo,
}: {
  app: AppState;
  rows: { c: Case; s: CaseStatus }[];
  onNew: () => void;
  onStart: () => void;
  /** On a phone the list of cases is another screen. */
  onList: () => void;
  /** Loads the example data; missing when it is already there. */
  demo?: () => void;
  /** Removes it; missing when there is none. */
  dropDemo?: () => void;
}) {
  const inbox = app.db.inbox.length;
  const { copied, copy } = useCopy();
  const todo = rows.flatMap(({ c, s }) => {
    if (!needsAction(c, s)) return [];
    const step = nextStep(
      c,
      s,
      scopedDb(app.db, c).deadlineRules.find((r) => r.category === c.category),
    );
    return step ? [{ c, step: short(step) }] : [];
  });
  const deadlines = rows.flatMap(({ c, s }) => s.open.map((d) => ({ c, d }))).sort((a, b) => a.d.left - b.d.left);
  return (
    <div className="detail-inner today-view">
      {rows.length > 0 && (
        <div className="back-row">
          <button className="btn small back" onClick={onList}>
            Wszystkie sprawy · {rows.filter((r) => r.c.stage !== "closed").length}
          </button>
        </div>
      )}
      <header>
        <div className="muted">{formatDate(app.today)}</div>
        <h1>Na dziś</h1>
        <p className="muted">
          <a className="btn small" style={{ float: "right" }} href="/api/calendar" title="Otwarte terminy z przypomnieniami, do kalendarza w telefonie lub Outlooku">
            Terminy do kalendarza
          </a>
          {todo.length > 0 && `${todo.length} ${plural(todo.length, "sprawa wymaga", "sprawy wymagają", "spraw wymaga")} działania. `}
          {inbox > 0 && `W skrzynce: ${inbox} do przypisania.`}
          {!todo.length && !inbox && (rows.length ? "Nic nie wymaga teraz działania." : "Nie ma jeszcze żadnych spraw.")}
        </p>
        {!rows.length && (
          <div className="toolbar">
            <button className="btn primary" onClick={onStart}>
              Zacznij: dane do pism
            </button>
            <button className="btn" onClick={onNew}>
              Nowa sprawa
            </button>
            {demo && (
              <button className="btn" onClick={demo}>
                Wczytaj dane demo
              </button>
            )}
          </div>
        )}
      </header>
      {dropDemo && (
        <div className="notice">
          <span>Oglądasz przykładowe sprawy.</span>
          <button className="btn small" onClick={dropDemo}>
            Usuń demo
          </button>
        </div>
      )}
      {todo.length > 0 && (
        <div className="today-steps">
          {todo.map(({ c, step }) => (
            <article key={c.id}>
              <CaseLink app={app} id={c.id} className="today-case">
                #{c.id} {c.title}
              </CaseLink>
              <StepCard of={`#${c.id} ${c.title}`} step={step} copied={copied} onRun={(a) => (a.type === "ask" ? void copy(a.command) : app.openCase(c.id, a.type === "open-case" ? undefined : a))} />
            </article>
          ))}
        </div>
      )}
      <InboxPanel app={app} />
      <SetupCard app={app} open={!rows.length} onStart={onStart} />
      <section className="panel">
        <h2 className="label" style={{ margin: 0 }}>
          Najbliższe terminy
        </h2>
        {deadlines.length ? (
          <div style={{ marginTop: 6 }}>
            {deadlines.slice(0, MAX_DEADLINES).map(({ c, d }) => (
              <button key={d.deadline.id} className="dl-row" onClick={() => app.openCase(c.id)}>
                <span className="lbl">
                  {d.deadline.party === "me" ? "Ja: " : ""}
                  {d.deadline.label}
                </span>
                <span className={`n tone-${d.state === "late" ? "late" : d.state === "soon" ? "soon" : "muted"}`}>
                  {d.left < 0 ? `+${plDays(-d.left)}` : d.left === 0 ? "dziś" : plDays(d.left)}
                </span>
                <span className="src">
                  {d.left < 0 ? "minął" : "do"} {formatDate(d.deadline.due)} · #{c.id} {c.title}
                </span>
              </button>
            ))}
            {deadlines.length > MAX_DEADLINES && <p className="muted">Dalszych terminów: {deadlines.length - MAX_DEADLINES}.</p>}
          </div>
        ) : (
          <p className="muted" style={{ margin: "8px 0 0" }}>
            Brak otwartych terminów.
          </p>
        )}
      </section>
    </div>
  );
}
