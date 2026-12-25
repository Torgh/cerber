"use client";
import { Fragment, useEffect, useState } from "react";
import { daysBetween, formatDate, plDays } from "@/lib/dates";
import { missingData } from "@/lib/complete";
import { signerHint } from "@/lib/papers";
import { ladder } from "@/lib/escalation";
import { excuseByKey } from "@/lib/excuses";
import { eventDates, personText } from "@/lib/format";
import type { LetterVariant } from "@/lib/letters";
import { nextStep, type StepAction } from "@/lib/nextStep";
import { scopedDb } from "@/lib/scope";
import { caseStatus, deadlineState, formalIssues, isIncomplete, pointLabel, promiseMoves, unproven, type CaseStatus, type DeadlineState } from "@/lib/status";
import {
  ADDRESSEE_LABEL,
  BASIS_LABEL,
  CATEGORY_LABEL,
  DECISION_LABEL,
  EVENT_LABEL,
  METHOD_LABEL,
  OUTGOING_KINDS,
  SIGNER_LABEL,
  STAGE_LABEL,
  type Case,
  type CaseEvent,
  type Deadline,
  type Draft,
  type FileRef,
  type InboxItem,
  type EventKind,
} from "@/lib/types";
import { action, fileUrl, toInbox } from "./api";
import type { AppState } from "./App";
import { AssessForm } from "./AssessForm";
import { CaseLink } from "./CaseLink";
import { CompleteForm } from "./CompleteForm";
import { countdownOf, deadlineStart } from "./countdown";
import { CaseForm, DeadlineForm, EventForm, LinkForm, useSubmit } from "./forms";
import { DraftView, draftState } from "./DraftView";
import { Compose } from "./letters";
import * as I from "./icons";
import { Menu } from "./Menu";
import { RecordForm, RecordsPanel, type RecordDialog } from "./records";
import { StepCard, useCopy } from "./StepCard";

type Dialog =
  | { kind: "case" }
  | { kind: "complete" }
  | { kind: "event"; event?: CaseEvent; initialKind?: EventKind; draft?: Draft; files?: File[]; incoming?: InboxItem }
  | { kind: "deadline"; deadline?: Deadline }
  | { kind: "assess"; event: CaseEvent }
  | { kind: "record"; record: RecordDialog }
  | { kind: "link"; event?: CaseEvent }
  | { kind: "compose"; variant?: LetterVariant }
  | null;

const EVENT_ICON: Record<EventKind, (p: { size?: number }) => React.ReactNode> = {
  submitted: I.Send,
  reminder: I.Clock,
  appeal: I.Scale,
  letter: I.Send,
  response: I.Inbox,
  call: I.Phone,
  visit: I.People,
  inspection: I.Wrench,
  note: I.Note,
};

/** This many newest events are shown whole; older ones fold to one line. */
const OPEN_EVENTS = 3;

const short = (d: string) => `${d.slice(8, 10)}.${d.slice(5, 7)}`;

function DateCell({ date }: { date: string }) {
  return (
    <span className="date">
      {short(date)}
      <small>{date.slice(0, 4)}</small>
    </span>
  );
}

/** The bar from my letter to the deadline and on to today. */
function Track({ c, s, today }: { c: Case; s: DeadlineState; today: string }) {
  const d = s.deadline;
  const start = deadlineStart(c, d);
  const allowed = Math.max(1, daysBetween(start, d.due));
  const late = s.state === "late" ? -s.left : 0;
  const elapsed = Math.max(0, daysBetween(start, today));
  const okShare = late ? allowed / (allowed + late) : 1;
  const nowAt = late ? 1 : Math.min(1, elapsed / allowed);
  const startLabel = c.events.find((e) => e.id === d.fromEventId)?.title ?? "Start";
  const dueLabel = (
    <span key="due">
      Termin {short(d.due)}
      <span className="src"> · {d.source ?? BASIS_LABEL[d.basis]}</span>
    </span>
  );
  const todayLabel = (
    <span key="today" style={{ color: "var(--text)", fontWeight: 600, whiteSpace: "nowrap" }}>
      Dziś {short(today)}
    </span>
  );
  return (
    <section className="panel track" aria-label="Oś terminu">
      <div className="ends">
        <span>
          {startLabel} {short(start)}
        </span>
        {late ? [dueLabel, todayLabel] : [todayLabel, dueLabel]}
      </div>
      <div className="rail-bar">
        {late ? (
          <>
            <span className="ok-part" style={{ width: `${okShare * 100}%` }} />
            <span className="late-part" style={{ flex: 1 }} />
          </>
        ) : (
          <>
            <span className="ok-part" style={{ width: `${nowAt * 100}%`, background: s.state === "soon" ? "var(--soon-fill)" : undefined }} />
            <span className="now" style={{ left: `calc(${nowAt * 100}% - 1px)` }} />
          </>
        )}
      </div>
      <div className="legend">
        <span style={{ color: "var(--info-text)" }}>
          {plDays(allowed)} na {d.party === "me" ? "działanie" : d.type === "reply" ? "odpowiedź" : "realizację"}
        </span>
        {late ? (
          <span style={{ color: "var(--late-text)", fontWeight: 600 }}>{plDays(late)} zwłoki</span>
        ) : (
          <span className={s.state === "soon" ? "tone-soon" : "muted"} style={{ fontWeight: 600 }}>
            {s.left === 0 ? "termin mija dziś" : `zostało ${plDays(s.left)}`}
          </span>
        )}
      </div>
    </section>
  );
}

function AnalysisBox({ e }: { e: CaseEvent }) {
  const a = e.analysis!;
  return (
    <div className="analysis">
      <h4>
        {a.by ? <I.Note size={14} /> : <I.Spark size={14} />} {a.by ? "Moja ocena" : "Analiza Claude"} · {formatDate(a.at.slice(0, 10))}
      </h4>
      <div style={{ whiteSpace: "pre-wrap" }}>{a.summary || (a.points?.length || a.decision || a.formal ? "" : "Przeczytane.")}</div>
      {(!!a.points?.length || !!a.issues?.length) && (
        <ul>
          {a.points?.map((p, i) => (
            <li key={`p${i}`}>
              <span className={`mark-${p.answered}`} aria-label={p.answered === "yes" ? "tak" : p.answered === "partly" ? "częściowo" : "nie"}>
                {p.answered === "yes" ? "✓" : p.answered === "partly" ? "½" : "✗"}
              </span>
              <span>
                {p.point}
                {p.gap && <span className="muted"> ({pointLabel(p)})</span>}
                {p.note && <span className="muted"> – {p.note}</span>}
                {p.basis && <span className="muted"> ({p.basis})</span>}
              </span>
            </li>
          ))}
          {a.issues?.map((x, i) => (
            <li key={`i${i}`}>
              <span className="mark-no" aria-label="zastrzeżenie">
                !
              </span>
              <span>
                {x.text}
                {x.source && <span className="muted"> ({x.source})</span>}
              </span>
            </li>
          ))}
        </ul>
      )}
      {(a.formal || a.decision) && (
        <div style={{ marginTop: 6, display: "flex", gap: 6, flexWrap: "wrap" }}>
          {a.decision && a.decision !== "none" && <span className={`chip${a.decision === "refused" ? " late" : a.decision === "granted" ? " ok" : " soon"}`}>{DECISION_LABEL[a.decision]}</span>}
          {a.formal?.signer && (
            <span className={`chip${a.formal.signer === "admin" || a.formal.signer === "other" ? " soon" : ""}`}>
              podpis: {a.formal.signedBy ?? SIGNER_LABEL[a.formal.signer]}
            </span>
          )}
          {a.formal?.appealInstruction !== undefined && (
            <span className={`chip${a.formal.appealInstruction ? " ok" : " late"}`}>{a.formal.appealInstruction ? "z pouczeniem" : "bez pouczenia o odwołaniu"}</span>
          )}
          {a.formal?.justification !== undefined && (
            <span className={`chip${a.formal.justification ? " ok" : " late"}`}>{a.formal.justification ? "z uzasadnieniem" : "bez uzasadnienia"}</span>
          )}
        </div>
      )}
      {!!a.excuses?.length && <div style={{ marginTop: 6 }}>Argumenty spółdzielni: {a.excuses.map((k) => excuseByKey(k).label).join(", ")}</div>}
      {a.nextStep && (
        <div style={{ marginTop: 6 }}>
          <strong>Następny krok:</strong> {a.nextStep}
        </div>
      )}
    </div>
  );
}

/** The form a step opens; undefined for a step that opens none. */
function stepDialog(a: StepAction | undefined, c: Case, inbox: InboxItem[]): Dialog | undefined {
  if (a?.type === "inbox") {
    const incoming = inbox.find((x) => x.id === a.itemId);
    return incoming && { kind: "event", incoming };
  }
  if (a?.type === "event") return { kind: "event", initialKind: a.kind, draft: c.drafts.find((d) => d.id === a.draftId) };
  if (a?.type === "deadline") return { kind: "deadline", deadline: c.deadlines.find((d) => d.id === a.deadlineId) };
  if (a?.type === "compose") return { kind: "compose", variant: a.variant };
  if (a?.type === "assess") {
    const event = c.events.find((e) => e.id === a.eventId);
    return event && { kind: "assess", event };
  }
  if (a?.type === "edit-case") return { kind: "case" };
  return undefined;
}

/** `start` is a step begun on another screen; it opens with the case. The letter on the screen is a part of the address. */
export default function CaseView({ app, c, start, onStarted, draftId, onDraft: setOpenDraft, onBack }: { app: AppState; c: Case; start?: StepAction; onStarted: () => void; draftId?: string; onDraft: (id: string | null) => void; onBack: () => void }) {
  const { db, today, reload } = app;
  const [dialog, setDialog] = useState<Dialog>(() => stepDialog(start, c, db.inbox) ?? null);
  const { copied, copy } = useCopy();
  const [toggled, setToggled] = useState<Record<string, boolean>>({});
  const [dragging, setDragging] = useState(false);
  useEffect(() => {
    if (!start) return;
    onStarted(); // once: coming back to the case later must not open the form again
  }, [start, onStarted]);
  const st: CaseStatus = caseStatus(c, today);
  const cd = countdownOf(c, st, today);
  const rule = scopedDb(db, c).deadlineRules.find((r) => r.category === c.category);
  const { error, run } = useSubmit();
  /** A change made with one click: what went wrong is shown, not lost. */
  const act = (op: string, args: object) =>
    run(async () => {
      await action(op, { caseId: c.id, ...args });
      await reload();
    });
  const closeAndReload = async () => {
    setDialog(null);
    await reload();
  };
  const shown = c.drafts.find((d) => d.id === draftId);

  const step = nextStep(c, st, rule);
  const runStep = (a: StepAction) => {
    if (a.type === "ask") void copy(a.command);
    else if (a.type === "open-draft") setOpenDraft(a.draftId);
    else if (a.type === "done") void act("updateDeadline", { deadlineId: a.deadlineId, patch: { doneAt: today } });
    else if (a.type === "accept") void act("updateEvent", { eventId: a.eventId, patch: { accepted: true } });
    else if (a.type === "stage") void act("updateCase", { patch: { stage: a.stage } });
    else setDialog(stepDialog(a, c, db.inbox) ?? null);
  };

  const newest = new Set(c.events.slice(-OPEN_EVENTS).map((e) => e.id));
  const isOpen = (e: CaseEvent) => toggled[e.id] ?? (newest.has(e.id) || st.toAnalyze.includes(e.id));
  const allOpen = c.events.every(isOpen);
  const analyzeCommand = `Przeanalizuj odpowiedź spółdzielni w sprawie #${c.id} (Cerber).`;

  const removeEvent = async (e: CaseEvent, alsoIn: Case[]) => {
    if (!confirm(alsoIn.length ? `Usunąć „${e.title}” z tej sprawy? W #${alsoIn.map((o) => o.id).join(", #")} pismo i pliki zostaną.` : `Usunąć zdarzenie „${e.title}” razem z plikami i terminem, który z niego wynika?`)) return;
    await act("deleteEvent", { eventId: e.id });
  };
  const removeFile = async (e: CaseEvent, f: FileRef, alsoIn: Case[]) => {
    if (alsoIn.length && !confirm(`Usunąć plik „${f.name}”? To samo pismo jest w #${alsoIn.map((o) => o.id).join(", #")}, więc zniknie i tam.`)) return;
    await act("removeFile", { eventId: e.id, fileId: f.id });
  };

  const bare = new Set(unproven(c).map((e) => e.id));
  const hint = signerHint(db, c);
  const attorneyUrl = `/api/papers?case=${c.id}${hint?.member ? `&member=${hint.member.id}` : ""}${hint ? `&proxy=${hint.sender.id}` : ""}`;
  const missing = c.stage === "closed" ? 0 : missingData(c).count;

  // Timeline, newest first: events, open deadlines on their day, today.
  type Item = { date: string; order: number; key: string; node: React.ReactNode };
  const items: Item[] = c.events.map((e) => {
    const Icon = EVENT_ICON[e.kind];
    const started = c.deadlines.filter((d) => d.fromEventId === e.id && d.type === "reply");
    const met = c.deadlines.filter((d) => d.doneEventId === e.id && d.party === "coop");
    const sender = e.senderId ? db.people.find((p) => p.id === e.senderId) : undefined;
    const alsoIn = e.linkId ? db.cases.filter((o) => o.id !== c.id && o.events.some((x) => x.linkId === e.linkId)) : [];
    const dates = eventDates(e);
    const open = isOpen(e);
    const toggle = () => setToggled((t) => ({ ...t, [e.id]: !open }));
    const metChips = met.map((d) => {
      const late = daysBetween(d.due, d.doneAt!);
      const dated = late > 0 && e.letterDate && e.letterDate <= d.due;
      return (
        <Fragment key={d.id}>
          {late > 0 ? <span className="chip late">odpowiedź {plDays(late)} po terminie</span> : <span className="chip ok">w terminie</span>}
          {dated && <span className="chip info">pismo datowane w terminie</span>}
          {d.type === "reply" && isIncomplete(e.analysis) && <span className="chip soon">niepełna odpowiedź</span>}
        </Fragment>
      );
    });
    if (!open)
      return {
        date: e.date,
        order: 0,
        key: e.id,
        node: (
          <li>
            <button className="ev folded" aria-expanded={false} onClick={toggle}>
              <DateCell date={e.date} />
              <span className="fold-main">
                <Icon size={14} />
                <span className="fold-title">{e.title}</span>
                {metChips}
                {e.files.length > 0 && (
                  <span className="fold-files" title="Załączniki">
                    <I.Clip size={12} /> {e.files.length}
                  </span>
                )}
              </span>
              <I.Chevron size={16} />
            </button>
          </li>
        ),
      };
    return {
      date: e.date,
      order: 0,
      key: e.id,
      node: (
        <li className="ev">
          <DateCell date={e.date} />
          <div style={{ minWidth: 0 }}>
            <div className="head">
              <button className="ev-title" aria-expanded={true} title="Zwiń" onClick={toggle}>
                {e.title}
              </button>
              <span className="kind">
                <Icon size={14} />
                {e.title !== EVENT_LABEL[e.kind] ? EVENT_LABEL[e.kind] : ""}
                {e.authority ? ` · ${e.authority}` : e.addressee ? ` · ${ADDRESSEE_LABEL[e.addressee]}` : ""}
                {e.cc ? ` · DW: ${e.cc.map((x) => ADDRESSEE_LABEL[x]).join(", ")}` : ""}
                {e.method ? ` · ${METHOD_LABEL[e.method]}` : ""}
                {e.reference ? ` · ${e.reference}` : ""}
              </span>
            </div>
            {(dates.length > 0 || sender || alsoIn.length > 0) && (
              <div className="sub" style={{ display: "flex", gap: 6, flexWrap: "wrap", alignItems: "center" }}>
                {dates.length > 0 && <span className={e.dateApprox ? "tone-soon" : undefined}>{dates.join(" · ")}</span>}
                {sender && <span>nadawca: {personText(db, sender)}</span>}
                {alsoIn.map((o) => (
                  <CaseLink key={o.id} app={app} id={o.id} className="chip info" title={o.title}>
                    to samo pismo w #{o.id}
                  </CaseLink>
                ))}
              </div>
            )}
            {e.description && <div className="body">{e.description}</div>}
            {!!e.files.length && (
              <div className="files">
                {e.files.map((f) => (
                  <span key={f.id} className="file">
                    <a href={fileUrl(f.id)} target="_blank" rel="noreferrer">
                      <I.Clip size={14} /> {f.name}
                      {f.pages ? ` · ${f.pages} str.` : ""}
                    </a>
                    <button className="file-x" aria-label={`Usuń ${f.name}`} title="Usuń plik" onClick={() => void removeFile(e, f, alsoIn)}>
                      ✕
                    </button>
                  </span>
                ))}
              </div>
            )}
            {started.map((d) => (
              <div key={d.id} className="sub">
                Termin odpowiedzi do {formatDate(d.due)} · {d.source ?? BASIS_LABEL[d.basis]}
              </div>
            ))}
            {bare.has(e.id) && (
              <div className="sub tone-soon">
                Brak potwierdzenia złożenia.{" "}
                <button className="btn link" onClick={() => setDialog({ kind: "event", event: e })}>
                  Dołącz
                </button>{" · "}
                <button className="btn link" onClick={() => void act("updateEvent", { eventId: e.id, patch: { proof: true } })}>
                  Mam je poza Cerberem
                </button>
              </div>
            )}
            {metChips.length > 0 && <div style={{ marginTop: 8, display: "flex", gap: 6, flexWrap: "wrap" }}>{metChips}</div>}
            {e.draftId && c.drafts.some((d) => d.id === e.draftId) && (
              <div className="sub">
                <button className="btn link" onClick={() => setOpenDraft(e.draftId!)}>
                  Treść pisma: projekt „{c.drafts.find((d) => d.id === e.draftId)!.title}”
                </button>
              </div>
            )}
            {e.analysis ? (
              <AnalysisBox e={e} />
            ) : (
              e.kind === "response" &&
              e.files.length > 0 && (
                <div className="analysis">
                  <h4>
                    <I.Spark size={14} /> Czeka na ocenę
                  </h4>
                  <button className="btn link" onClick={() => setDialog({ kind: "assess", event: e })}>
                    Oceń odpowiedź
                  </button>{" "}
                  <span className="muted">albo</span>{" "}
                  <button className="btn link" onClick={() => copy(analyzeCommand)}>
                    {copied === analyzeCommand ? "Skopiowano ✓" : `Kopiuj: „Przeanalizuj odpowiedź spółdzielni w sprawie #${c.id}”`}
                  </button>
                </div>
              )
            )}
          </div>
          <Menu
            label={`Działania: ${e.title}`}
            items={[
              { label: "Edytuj / dołącz plik", run: () => setDialog({ kind: "event", event: e }) },
              ...(e.kind === "response" ? [{ label: e.analysis ? "Popraw ocenę" : "Oceń odpowiedź", run: () => setDialog({ kind: "assess", event: e }) }] : []),
              ...((OUTGOING_KINDS.includes(e.kind) || e.kind === "response") && db.cases.length > 1
                ? [{ label: "Także w innej sprawie", run: () => setDialog({ kind: "link", event: e }) }]
                : []),
              { label: "Usuń", danger: true, run: () => void removeEvent(e, alsoIn) },
            ]}
          />
        </li>
      ),
    };
  });
  for (const s of st.open) {
    const d = s.deadline;
    items.push({
      date: d.due,
      order: 1,
      key: d.id,
      node: (
        <li className={`ev marker${s.state === "late" ? " late" : ""}`}>
          <DateCell date={d.due} />
          <span>
            {d.party === "me" ? "Mój termin: " : ""}
            {d.label} –{" "}
            {s.state === "late" ? d.type === "reply" ? "minął, brak odpowiedzi" : `minął, nie ${d.party === "coop" ? "wykonano" : "zrobione"}` : s.left === 0 ? "mija dziś" : `zostało ${plDays(s.left)}`}
          </span>
        </li>
      ),
    });
  }
  if (c.stage !== "closed")
    items.push({
      date: today,
      order: 2,
      key: "today",
      node: (
        <li className="ev today">
          <DateCell date={today} />
          <span>dziś</span>
        </li>
      ),
    });
  items.sort((a, b) => a.date.localeCompare(b.date) || a.order - b.order).reverse();

  const deadlines = c.deadlines.map((d) => deadlineState(d, today, c)).sort((a, b) => a.deadline.due.localeCompare(b.deadline.due));
  const route = ladder(db, c, today);
  const formalCount = c.events.filter((e) => formalIssues(e.analysis).length).length;
  const lastEvent = c.events[c.events.length - 1];

  const dialogs = (
    <>
      {dialog?.kind === "case" && <CaseForm c={c} onClose={() => setDialog(null)} onSaved={closeAndReload} />}
      {dialog?.kind === "complete" && <CompleteForm c={c} onClose={() => setDialog(null)} onSaved={closeAndReload} />}
      {dialog?.kind === "record" && <RecordForm kind={dialog.record} c={c} today={today} onClose={() => setDialog(null)} onSaved={closeAndReload} />}
      {dialog?.kind === "assess" && <AssessForm c={c} e={dialog.event} onClose={() => setDialog(null)} onSaved={closeAndReload} />}
      {dialog?.kind === "event" && (
        <EventForm
          c={c}
          event={dialog.event}
          db={db}
          initialKind={dialog.initialKind}
          draft={dialog.draft}
          initialFiles={dialog.files}
          incoming={dialog.incoming}
          today={today}
          onClose={() => setDialog(null)}
          onSaved={async () => {
            if (dialog.draft) setOpenDraft(null); // sent: back to the timeline, where it is now
            await closeAndReload();
          }}
        />
      )}
      {dialog?.kind === "deadline" && <DeadlineForm c={c} deadline={dialog.deadline} today={today} onClose={() => setDialog(null)} onSaved={closeAndReload} />}
      {dialog?.kind === "compose" && (
        <Compose
          db={db}
          c={c}
          today={today}
          initial={dialog.variant}
          reload={reload}
          onClose={() => setDialog(null)}
          onSaved={async (id) => {
            await closeAndReload();
            setOpenDraft(id);
          }}
        />
      )}
      {dialog?.kind === "link" && <LinkForm c={c} cases={db.cases} event={dialog.event} onClose={() => setDialog(null)} onSaved={closeAndReload} />}
    </>
  );
  if (shown)
    return (
      <div className="detail-inner">
        <DraftView key={shown.id} db={db} c={c} d={shown} today={today} copied={copied} copy={copy} mailFrom={app.mailFrom} onBack={() => setOpenDraft(null)} onSent={() => setDialog({ kind: "event", draft: shown })} reload={reload} />
        {dialogs}
      </div>
    );

  return (
    <div
      className="detail-inner"
      onDragOver={(e) => {
        if (dialog || !e.dataTransfer.types.includes("Files")) return;
        e.preventDefault();
        setDragging(true);
      }}
      onDragLeave={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setDragging(false);
      }}
      onDrop={(e) => {
        setDragging(false);
        if (dialog || !e.dataTransfer.files.length) return;
        e.preventDefault();
        const dropped = [...e.dataTransfer.files];
        // One e-mail: its dates and number are read first. It waits in the inbox until the form is saved.
        if (dropped.length === 1 && /\.(eml|msg)$/i.test(dropped[0].name))
          void toInbox(dropped)
            .then(async ([incoming]) => {
              await reload();
              setDialog({ kind: "event", incoming });
            })
            .catch(() => setDialog({ kind: "event", initialKind: "response", files: dropped }));
        else setDialog({ kind: "event", initialKind: "response", files: dropped });
      }}
    >
      {dragging && (
        <div className="drop-hint">
          <span>Upuść skan, żeby dodać odpowiedź spółdzielni</span>
        </div>
      )}
      <div className="back-row">
        <button className="btn small back" onClick={onBack}>
          <I.Back size={16} /> Lista
        </button>
      </div>

      {error && <div className="error">{error}</div>}

      <header className="case-head">
        <div className="info">
          <div className="kicker">
            {c.urgent && <span className="chip late">pilne</span>} #{c.id} · {CATEGORY_LABEL[c.category]} · {STAGE_LABEL[c.stage]}
            {c.demo ? " · demo" : ""}
          </div>
          <h1>{c.title}</h1>
          {step && <StepCard step={step} copied={copied} onRun={runStep} className="step-top" />}
          {c.description && <p className="desc">{c.description}</p>}
        </div>
        {c.stage !== "draft" && (
          <div className={`big-count${cd.tone === "late" ? " late" : cd.tone === "soon" ? " soon" : ""}`}>
            <div className={`num tone-${cd.tone}`} style={cd.num.length > 3 ? { fontSize: 32 } : undefined}>
              {cd.num}
            </div>
            <div className="what">{cd.what}</div>
            <div className="sub">
              {st.next
                ? `${st.next.state === "late" ? "termin minął" : "termin"} ${formatDate(st.next.deadline.due)}`
                : lastEvent
                  ? `ostatnio ${formatDate(lastEvent.date)}`
                  : ""}
            </div>
          </div>
        )}
      </header>

      {st.next && <Track c={c} s={st.next} today={today} />}

      <div className="cols">
        <section aria-label="Oś czasu" style={{ minWidth: 0 }}>
          <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12, flexWrap: "wrap", marginBottom: 12 }}>
            <h2 className="label" style={{ margin: 0 }}>
              Oś czasu
            </h2>
            <div className="toolbar">
              {c.events.length > OPEN_EVENTS && (
                <button className="btn small ghost" onClick={() => setToggled(Object.fromEntries(c.events.map((e) => [e.id, !allOpen])))}>
                  {allOpen ? "Zwiń wszystkie" : "Rozwiń wszystkie"}
                </button>
              )}
              <button className="btn small" onClick={() => setDialog({ kind: "record", record: "call" })}>
                <I.Phone size={16} /> Telefon
              </button>
              <button className="btn small" onClick={() => setDialog({ kind: "event" })}>
                <I.Plus size={16} /> Zdarzenie
              </button>
              <button className="btn small" onClick={() => setDialog({ kind: "event", initialKind: "response" })}>
                <I.Inbox size={16} /> Wgraj odpowiedź
              </button>
            </div>
          </div>
          {items.length ? (
            <ol className="timeline">
              {items.map((i) => (
                <Fragment key={i.key}>{i.node}</Fragment>
              ))}
            </ol>
          ) : (
            <p className="muted">Brak zdarzeń.</p>
          )}
        </section>

        <aside className="side">
          {step && <StepCard step={step} copied={copied} onRun={runStep} className="step-side" />}

          {hint && (
            <div className="panel">
              <h2 className="label" style={{ margin: 0 }}>
                Podpisuje członek
              </h2>
              <p className="muted" style={{ margin: "6px 0 10px", fontSize: 13 }}>
                Takie pismo składa członek spółdzielni ({hint.why}), a ostatnie wysłano od: {hint.sender.name}.{" "}
                {hint.member ? `Następne niech podpisze ${hint.member.name}. Gdy podpisuje kto inny, dołącz pełnomocnictwo; spółdzielnia może mimo to żądać podpisu członka.` : "Dodaj członka w zakładce Zestawienie, w części Osoby."}
              </p>
              <div className="toolbar">
                <a className="btn small" href={attorneyUrl} target="_blank" rel="noreferrer">
                  Pełnomocnictwo do druku
                </a>
                <a className="btn small" href={`${attorneyUrl}&format=docx`}>
                  DOCX
                </a>
              </div>
            </div>
          )}

          {missing > 0 && (
            <div className="panel">
              <h2 className="label" style={{ margin: 0 }}>
                Brakuje danych
              </h2>
              <p className="muted" style={{ margin: "6px 0 10px", fontSize: 13 }}>
                Temat, adresaci lub rozstrzygnięcie nie są zapisane, więc Cerber gorzej dobiera pisma i przepisy. Ma gotowe propozycje.
              </p>
              <button className="btn small" onClick={() => setDialog({ kind: "complete" })}>
                Uzupełnij ({missing})
              </button>
            </div>
          )}

          <div className="panel">
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
              <h2 className="label" style={{ margin: 0 }}>
                Terminy
              </h2>
              <button className="btn link" style={{ fontSize: 13 }} onClick={() => setDialog({ kind: "deadline" })}>
                + Dodaj
              </button>
            </div>
            {deadlines.length ? (
              <div style={{ marginTop: 6 }}>
                {deadlines.map((s) => (
                  <button key={s.deadline.id} className={`dl-row ${s.state}`} onClick={() => setDialog({ kind: "deadline", deadline: s.deadline })}>
                    <span className="lbl">
                      {s.deadline.party === "me" ? "Ja: " : ""}
                      {s.deadline.label}
                    </span>
                    <span className={`n tone-${s.state === "late" ? "late" : s.state === "soon" || s.incomplete ? "soon" : s.state === "done" ? "ok" : "muted"}`}>
                      {s.incomplete ? "½" : s.state === "done" ? "✓" : s.state === "dropped" ? "—" : s.left < 0 ? `+${-s.left}` : s.left}
                    </span>
                    <span className="src">
                      do {formatDate(s.deadline.due)} · {s.deadline.source ?? BASIS_LABEL[s.deadline.basis]}
                      {s.deadline.doneAt ? ` · ${s.incomplete ? "odpowiedź niepełna" : "spełniony"} ${formatDate(s.deadline.doneAt)}` : ""}
                      {s.datedInTime ? ` (pismo z ${formatDate(s.datedInTime)})` : ""}
                      {s.deadline.dropped ? " · nieaktualny" : ""}
                      {(() => {
                        const pm = promiseMoves(s.deadline);
                        return pm.moved ? ` · przesuwany ${pm.moved}×${pm.broken ? `, ${pm.broken}× po terminie` : ""}: ${pm.dates.map((x) => formatDate(x)).join(" → ")}` : "";
                      })()}
                    </span>
                  </button>
                ))}
              </div>
            ) : (
              <p className="muted" style={{ margin: "8px 0 0", fontSize: 13 }}>
                Brak terminów.
              </p>
            )}
          </div>

          {c.events.length > 0 && c.stage !== "closed" && (
            <div className="panel">
              <h2 className="label" style={{ margin: 0 }}>
                Droga sprawy
              </h2>
              <ol className="ladder">
                {route.steps.map((s) => (
                  <li key={s.rung} className={s.state} aria-current={s.state === "now" ? "step" : undefined}>
                    <strong>{s.label}</strong>
                    {s.text && <span className="muted"> {s.text}</span>}
                    {s.variant && (
                      <button className="btn link" onClick={() => setDialog({ kind: "compose", variant: s.variant })}>
                        Przygotuj pismo
                      </button>
                    )}
                  </li>
                ))}
                {route.outside && (
                  <li className="later">
                    <strong>{route.outside.name}</strong> <span className="muted">{route.outside.when}</span>
                    <button className="btn link" onClick={() => setDialog({ kind: "compose", variant: "outside" })}>
                      Przygotuj pismo
                    </button>
                  </li>
                )}
              </ol>
            </div>
          )}

          {c.stage !== "closed" && !c.drafts.length && (
            <button className="btn" onClick={() => setDialog({ kind: "compose" })}>
              Przygotuj pismo
            </button>
          )}
          {c.drafts.length > 0 && (
            <div className="panel">
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                <h2 className="label" style={{ margin: 0 }}>
                  Projekty pism
                </h2>
                {c.stage !== "closed" && (
                  <button className="btn link" style={{ fontSize: 13 }} onClick={() => setDialog({ kind: "compose" })}>
                    + Przygotuj
                  </button>
                )}
              </div>
              <div style={{ marginTop: 6 }}>
                {[...c.drafts].reverse().map((d) => (
                  <button key={d.id} className="dl-row" onClick={() => setOpenDraft(d.id)}>
                    <strong>{d.title}</strong>
                    <I.Chevron size={16} />
                    <span className={`src${d.sentAt ? "" : " tone-soon"}`}>{draftState(d)}</span>
                  </button>
                ))}
              </div>
            </div>
          )}

          <RecordsPanel c={c} act={act} onAdd={(record) => setDialog({ kind: "record", record })} onClaim={() => setDialog({ kind: "compose", variant: "claim" })} />

          {(c.related?.length ?? 0) > 0 && (
            <div className="panel">
              <h2 className="label" style={{ margin: 0 }}>
                Powiązane sprawy
              </h2>
              <ul className="plain" style={{ margin: "6px 0 0", padding: 0, listStyle: "none", fontSize: 14 }}>
                {c.related!.map((id) => {
                  const o = db.cases.find((x) => x.id === id);
                  return (
                    <li key={id} style={{ display: "flex", gap: 8, alignItems: "baseline", marginTop: 4 }}>
                      <span style={{ flex: 1 }}>
                        <CaseLink app={app} id={id}>
                          #{id} {o?.title ?? ""}
                        </CaseLink>
                      </span>
                      <button
                        className="btn link"
                        style={{ fontSize: 12 }}
                        title="Rozłącz"
                        onClick={async () => {
                          await action("linkCases", { caseId: c.id, otherCaseId: id, unlink: true });
                          await reload();
                        }}
                      >
                        rozłącz
                      </button>
                    </li>
                  );
                })}
              </ul>
            </div>
          )}

          <div className="panel">
            <h2 className="label" style={{ margin: 0 }}>
              Sprawa
            </h2>
            <div className="muted" style={{ fontSize: 13, marginTop: 6 }}>
              Założona {formatDate(c.createdAt.slice(0, 10))}
              {rule ? ` · reguła: ${plDays(rule.days)} (${rule.source})` : ""}
              {formalCount ? ` · odpowiedzi z brakami formalnymi: ${formalCount}` : ""}
            </div>
            <div className="toolbar" style={{ marginTop: 10 }}>
              <button className="btn small" onClick={() => setDialog({ kind: "case" })}>
                Edytuj / zamknij
              </button>
              <a className="btn small" href={`/api/export/${c.id}`} target="_blank" rel="noreferrer" title="Chronologia do skargi: pisma, terminy, obietnice, braki – do druku lub PDF">
                Zestawienie
              </a>
              {db.cases.length > 1 && (
                <button className="btn small" onClick={() => setDialog({ kind: "link" })}>
                  Powiąż
                </button>
              )}
              <button
                className="btn small danger"
                onClick={async () => {
                  if (!confirm(`Usunąć całą sprawę #${c.id} razem ze skanami? Przez 30 dni będzie w koszu.`)) return;
                  await run(async () => {
                    await action("deleteCase", { caseId: c.id });
                    onBack();
                    await reload();
                  });
                }}
              >
                Usuń
              </button>
            </div>
          </div>
        </aside>
      </div>

      {dialogs}
    </div>
  );
}
