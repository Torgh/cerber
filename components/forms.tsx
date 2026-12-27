"use client";
import { createContext, useContext, useEffect, useId, useMemo, useRef, useState } from "react";
import { deadlineFrom, formatDate, isValidDate, plCount } from "@/lib/dates";
import { organOf, replyRule } from "@/lib/filing";
import { inboxEvent } from "@/lib/inbox";
import { answerable } from "@/lib/ops";
import { presend } from "@/lib/presend";
import { scopedDb } from "@/lib/scope";
import { TOPICS } from "@/lib/topics";
import { Checks } from "./Checks";
import {
  ADDRESSEE_LABEL,
  ADDRESSEES,
  BASIS_LABEL,
  CATEGORIES,
  CATEGORY_LABEL,
  EVENT_KINDS,
  EVENT_LABEL,
  METHOD_LABEL,
  OUTCOME_LABEL,
  OUTGOING_KINDS,
  STAGE_LABEL,
  STAGES,
  type Addressee,
  type Case,
  type CaseEvent,
  type Category,
  type Db,
  type Deadline,
  type DeadlineBasis,
  type Draft,
  type EventKind,
  type InboxItem,
  type Method,
  type Outcome,
  type Party,
  type Person,
  type PersonRole,
  type Stage,
  ROLE_LABEL,
} from "@/lib/types";
import { action, fileUrl, upload } from "./api";
import { ask } from "./ask";

const FOCUSABLE = "button:not(:disabled), input:not(:disabled), select:not(:disabled), textarea:not(:disabled), summary, a[href]";

const Dismiss = createContext<() => void>(() => {});

/** "Anuluj" of a dialog: like Escape, it asks before typed text is thrown away. */
export function CancelButton() {
  const dismiss = useContext(Dismiss);
  return (
    <button type="button" className="btn" onClick={dismiss}>
      Anuluj
    </button>
  );
}

/** Open dialogs, the top one last: only that one answers the keyboard. */
const stack: object[] = [];

/** A dialog that keeps the focus inside and asks before Escape, "Anuluj" or a click beside it throws away typed text. */
export function Modal({
  title,
  onClose,
  onFiles,
  initiallyDirty = false,
  size,
  children,
}: {
  title: string;
  onClose: () => void;
  /** Takes files dropped on the dialog. */
  onFiles?: (files: File[]) => void;
  initiallyDirty?: boolean;
  /** "split": something to look at beside the form; "small": a question. */
  size?: "split" | "small";
  children: React.ReactNode;
}) {
  const box = useRef<HTMLDivElement>(null);
  const dirty = useRef(initiallyDirty);
  const [opener] = useState(() => document.activeElement);
  const dismiss = async () => {
    if (!dirty.current || (await ask({ title: "Zamknąć bez zapisywania?", text: "Wpisane zmiany przepadną.", yes: "Odrzuć zmiany", no: "Wróć do edycji", danger: true }))) onClose();
  };

  useEffect(() => {
    const el = box.current!;
    if (!el.contains(document.activeElement)) (el.querySelector<HTMLElement>("input[type=radio]:checked, input:not(:disabled):not([type=radio]), select:not(:disabled), textarea") ?? el).focus();
    return () => {
      if (opener instanceof HTMLElement && opener.isConnected) opener.focus();
    };
  }, [opener]);

  useEffect(() => {
    stack.push(box);
    return () => void stack.splice(stack.indexOf(box), 1);
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (stack.at(-1) !== box) return;
      if (e.key === "Escape") {
        e.stopImmediatePropagation(); // the dialog under this one must not close with it
        return void dismiss();
      }
      if (e.key !== "Tab") return;
      const all = [...box.current!.querySelectorAll<HTMLElement>(FOCUSABLE)].filter((x) => x.getClientRects().length);
      const first = all[0];
      const last = all[all.length - 1];
      const at = document.activeElement;
      const outside = !box.current!.contains(at) || at === box.current;
      if (outside || at === (e.shiftKey ? first : last)) {
        e.preventDefault();
        (e.shiftKey ? last : first)?.focus();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  return (
    <div
      className="modal-backdrop"
      onMouseDown={(e) => e.target === e.currentTarget && void dismiss()}
      onDrop={(e) => {
        if (!onFiles || !e.dataTransfer.files.length) return;
        e.preventDefault();
        dirty.current = true;
        onFiles([...e.dataTransfer.files]);
      }}
    >
      <div
        ref={box}
        className={`modal${size ? ` ${size}` : ""}`}
        role="dialog"
        aria-modal="true"
        aria-label={title}
        tabIndex={-1}
        onChange={() => {
          dirty.current = true;
        }}
      >
        <h2>{title}</h2>
        <Dismiss.Provider value={dismiss}>{children}</Dismiss.Provider>
      </div>
    </div>
  );
}

export function useSubmit() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const run = async (fn: () => Promise<void>) => {
    setBusy(true);
    setError(null);
    try {
      await fn();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  return { busy, error, run };
}

export function CaseForm({ c, onClose, onSaved }: { c: Case; onClose: () => void; onSaved: (id: number) => void }) {
  const [title, setTitle] = useState(c.title);
  const [category, setCategory] = useState<Category>(c.category);
  const [topic, setTopic] = useState(c.topic ?? "");
  const [description, setDescription] = useState(c.description ?? "");
  const [stage, setStage] = useState<Stage>(c.stage);
  const [outcome, setOutcome] = useState<Outcome | "">(c.outcome ?? "");
  const [urgent, setUrgent] = useState(!!c.urgent);
  const { busy, error, run } = useSubmit();
  const save = () =>
    run(async () => {
      await action("updateCase", { caseId: c.id, patch: { title, category, topic, description, stage, urgent, outcome: stage === "closed" && outcome ? outcome : null } });
      onSaved(c.id);
    });
  return (
    <Modal title={`Sprawa #${c.id}`} onClose={onClose}>
      <label className="field">
        <span>Tytuł</span>
        <input type="text" value={title} autoFocus onChange={(e) => setTitle(e.target.value)} placeholder="np. Przeciek z pionu w łazience" />
      </label>
      <label className="field">
        <span>Kategoria</span>
        <select value={category} onChange={(e) => setCategory(e.target.value as Category)}>
          {CATEGORIES.map((k) => (
            <option key={k} value={k}>
              {CATEGORY_LABEL[k]}
            </option>
          ))}
        </select>
      </label>
      <label className="field">
        <span>Temat (od niego zależą przepisy w pismach)</span>
        <select value={topic} onChange={(e) => setTopic(e.target.value)}>
          <option value="">nie wybrano</option>
          {TOPICS.map((t) => (
            <option key={t.key} value={t.key}>
              {t.label}
            </option>
          ))}
        </select>
      </label>
      <label className="field">
        <span>Opis – czego dotyczy i czego żądam</span>
        <textarea rows={4} value={description} onChange={(e) => setDescription(e.target.value)} />
      </label>
      <label className="radio">
        <input type="checkbox" checked={urgent} onChange={(e) => setUrgent(e.target.checked)} />
        Pilne: zagrożenie dla ludzi lub mienia (sprawa na górze listy)
      </label>
      <div className="row">
          <label className="field">
            <span>Etap</span>
            <select value={stage} onChange={(e) => setStage(e.target.value as Stage)}>
              {STAGES.map((s) => (
                <option key={s} value={s}>
                  {STAGE_LABEL[s]}
                </option>
              ))}
            </select>
          </label>
          {stage === "closed" && (
            <label className="field">
              <span>Wynik</span>
              <select value={outcome} onChange={(e) => setOutcome(e.target.value as Outcome)}>
                <option value="">—</option>
                {(Object.keys(OUTCOME_LABEL) as Outcome[]).map((o) => (
                  <option key={o} value={o}>
                    {OUTCOME_LABEL[o]}
                  </option>
                ))}
              </select>
            </label>
          )}
      </div>
      {error && <div className="error" role="alert">{error}</div>}
      <div className="actions">
        <CancelButton />
        <button className="btn primary" disabled={busy || !title.trim()} onClick={save}>
          Zapisz
        </button>
      </div>
    </Modal>
  );
}

type DeadlineMode = "rule" | "days" | "date" | "none";

export function EventForm({
  c,
  event,
  db: all,
  today,
  initialKind,
  draft,
  initialFiles = [],
  incoming,
  onClose,
  onSaved,
}: {
  c: Case;
  event?: CaseEvent;
  db: Db;
  today: string;
  initialKind?: EventKind;
  /** Files dropped on the case. */
  initialFiles?: File[];
  /** Something from the inbox: its files and what was read from it, to check and approve. */
  incoming?: InboxItem;
  /** Marking this draft as sent: the new event is my letter with its text. */
  draft?: Draft;
  onClose: () => void;
  onSaved: () => void;
}) {
  const db = useMemo(() => scopedDb(all, c), [all, c]);
  const [read] = useState(() => (incoming ? inboxEvent(db, incoming, today) : undefined));
  const [kind, setKind] = useState<EventKind>(event?.kind ?? read?.kind ?? initialKind ?? draft?.kind ?? (draft ? "letter" : c.events.length ? "response" : "submitted"));
  const [date, setDate] = useState(event?.date ?? read?.date ?? today);
  const [title, setTitle] = useState(event?.title ?? draft?.title ?? read?.title ?? "");
  const [description, setDescription] = useState(event?.description ?? incoming?.note ?? "");
  const [method, setMethod] = useState<Method | "">(event?.method ?? read?.method ?? "");
  const [reference, setReference] = useState(event?.reference ?? read?.reference ?? "");
  const [letterDate, setLetterDate] = useState(event?.letterDate ?? read?.letterDate ?? "");
  const [registeredDate, setRegisteredDate] = useState(event?.registeredDate ?? "");
  const [dateApprox, setDateApprox] = useState(!!event?.dateApprox);
  const [senderId, setSenderId] = useState(event?.senderId ?? draft?.senderId ?? "");
  const [files, setFiles] = useState<File[]>(initialFiles);
  const [chosenMode, setChosenMode] = useState<DeadlineMode>(draft?.replyDays ? "days" : "rule");
  const [addressee, setAddressee] = useState<Addressee | "">(event?.addressee ?? draft?.addressee ?? "");
  const [authority, setAuthority] = useState(event?.authority ?? draft?.authority ?? "");
  const [skipped, setSkipped] = useState<string[]>([]);
  const people = db.people;
  const [days, setDays] = useState(draft?.replyDays ? String(draft.replyDays) : "");
  const [due, setDue] = useState("");
  const [basis, setBasis] = useState<DeadlineBasis>(draft?.replyDays ? "letter" : "manual");
  const [source, setSource] = useState(draft?.replyDays ? "termin wyznaczony w piśmie" : "");
  const [moreOpen] = useState(!!(letterDate || registeredDate || senderId || dateApprox));
  const { busy, error, run } = useSubmit();
  const addFiles = (more: File[]) => setFiles((f) => [...f, ...more]);
  const outgoing = OUTGOING_KINDS.includes(kind);
  const external = outgoing && addressee === "external";
  const rule = outgoing ? replyRule(db, c.category, kind, addressee || undefined) : undefined;
  const mode = chosenMode === "rule" && !rule ? "days" : chosenMode;
  const setMode = setChosenMode;
  const modeName = useId();
  // Which letters this reply answers; each can be unticked (an interim reply settles nothing).
  const open = kind === "response" && !event && isValidDate(date) ? answerable(c, date, authority.trim() || undefined) : [];
  const checks = draft ? presend(db, c, { ...draft, kind, addressee: addressee || undefined, authority: external ? authority : undefined, senderId: senderId || undefined }, today).filter((x) => x.level !== "ok") : [];
  const validDate = isValidDate(date);
  const preview =
    !validDate || !outgoing
      ? null
      : mode === "rule" && rule
        ? deadlineFrom(date, rule.days, rule.months)
        : mode === "days" && Number(days) > 0
          ? deadlineFrom(date, Number(days))
          : mode === "date" && isValidDate(due)
            ? due
            : null;

  const dates = {
    letterDate: kind === "response" && isValidDate(letterDate) ? letterDate : null,
    registeredDate: outgoing && isValidDate(registeredDate) ? registeredDate : null,
    dateApprox,
    senderId: outgoing && senderId ? senderId : null,
    addressee: outgoing && addressee ? addressee : null,
    authority: (external || kind === "response") && authority.trim() ? authority.trim() : null,
  };
  const save = () =>
    run(async () => {
      if (event) {
        await action("updateEvent", { caseId: c.id, eventId: event.id, patch: { kind, date, title, description, method: method || null, reference, ...dates } });
        if (files.length) await upload("attachFiles", { caseId: c.id, eventId: event.id }, files);
      } else {
        const replyDeadline = !outgoing
          ? undefined
          : mode === "rule"
            ? undefined
            : mode === "none"
              ? null
              : mode === "days"
                ? Number(days) > 0
                  ? { days: Number(days), basis, source }
                  : null
                : isValidDate(due)
                  ? { due, basis, source }
                  : null;
        const ev = {
          date,
          kind,
          title,
          description,
          method: method || undefined,
          reference,
          replyDeadline,
          letterDate: dates.letterDate ?? undefined,
          registeredDate: dates.registeredDate ?? undefined,
          dateApprox: dates.dateApprox || undefined,
          senderId: dates.senderId ?? undefined,
          addressee: dates.addressee ?? undefined,
          authority: dates.authority ?? undefined,
          answers: open.length && skipped.length ? open.filter((d) => !skipped.includes(d.id)).map((d) => d.id) : undefined,
        };
        if (draft) await upload("sendDraft", { caseId: c.id, draftId: draft.id, event: ev }, files);
        else await upload("addEvent", { caseId: c.id, event: ev, inboxId: incoming?.id }, files);
      }
      onSaved();
    });

  return (
    <Modal title={event ? "Edytuj zdarzenie" : draft ? "Wysłane pismo" : "Nowe zdarzenie"} onClose={onClose} onFiles={addFiles} initiallyDirty={initialFiles.length > 0}>
      {incoming && (
        <div className="incoming">
          <div className="files">
            {incoming.files.map((f) => (
              <span key={f.id} className="file">
                <a href={fileUrl(f.id)} target="_blank" rel="noreferrer">
                  {f.name}
                </a>
              </span>
            ))}
          </div>
          <div className="muted">Daty i sygnaturę odczytał Cerber. Porównaj je z pismem, zanim zapiszesz.</div>
        </div>
      )}
      {draft && <p className="muted" style={{ marginTop: 0 }}>Pismo z projektu „{draft.title}” trafi na oś czasu, a projekt zostanie oznaczony jako wysłany.</p>}
      <div className="row">
        <label className="field">
          <span>Rodzaj</span>
          <select value={kind} onChange={(e) => setKind(e.target.value as EventKind)}>
            {(draft || event?.draftId ? OUTGOING_KINDS : EVENT_KINDS).map((k) => (
              <option key={k} value={k}>
                {EVENT_LABEL[k]}
              </option>
            ))}
          </select>
        </label>
        <label className="field">
          <span>{outgoing ? "Data złożenia / doręczenia" : kind === "response" ? "Data otrzymania" : "Data"}</span>
          <input type="date" value={date} max={outgoing || kind === "response" || kind === "call" ? today : undefined} onChange={(e) => setDate(e.target.value)} />
        </label>
      </div>
      {event && kind !== event.kind && (outgoing || kind === "response" || OUTGOING_KINDS.includes(event.kind) || event.kind === "response") && (
        <div className="muted">Po zmianie rodzaju Cerber od nowa ustali terminy związane z tym zdarzeniem.</div>
      )}
      <label className="field">
        <span>Tytuł</span>
        <input type="text" value={title} placeholder={EVENT_LABEL[kind]} onChange={(e) => setTitle(e.target.value)} />
      </label>
      {checks.length > 0 && (
        <div className="field-like">
          <span>Sprawdź przed wysłaniem</span>
          <Checks items={checks} />
        </div>
      )}
      {(outgoing || kind === "response") && (
        <div className="row">
          {outgoing && (
            <label className="field">
              <span>Adresat</span>
              <select value={addressee} onChange={(e) => setAddressee(e.target.value as Addressee | "")}>
                <option value="">{kind === "appeal" ? `${ADDRESSEE_LABEL.council} (domyślnie)` : "nie wybrano"}</option>
                {ADDRESSEES.map((a) => (
                  <option key={a} value={a}>
                    {ADDRESSEE_LABEL[a]}
                  </option>
                ))}
              </select>
            </label>
          )}
          {(external || kind === "response") && (
            <label className="field">
              <span>{external ? "Nazwa organu" : "Organ, jeśli to nie spółdzielnia"}</span>
              <input type="text" value={authority} placeholder="np. Urząd miasta, wydział środowiska" onChange={(e) => setAuthority(e.target.value)} />
            </label>
          )}
        </div>
      )}
      {(outgoing || kind === "response") && (
        <div className="row">
          <label className="field">
            <span>Sposób</span>
            <select value={method} onChange={(e) => setMethod(e.target.value as Method)}>
              <option value="">—</option>
              {(Object.keys(METHOD_LABEL) as Method[]).map((m) => (
                <option key={m} value={m}>
                  {METHOD_LABEL[m]}
                </option>
              ))}
            </select>
          </label>
          <label className="field">
            <span>Sygnatura / L.dz.</span>
            <input type="text" value={reference} onChange={(e) => setReference(e.target.value)} />
          </label>
        </div>
      )}
      <label className="field">
        <span>Treść / notatka</span>
        <textarea rows={4} value={description} onChange={(e) => setDescription(e.target.value)} />
      </label>
      <div className="field-like">
        <span>{kind === "response" ? "Skan odpowiedzi (PDF, zdjęcia)" : "Załączniki (skan pisma, potwierdzenie nadania…)"}</span>
        <div className="files" style={{ marginTop: 0 }}>
          <label className="btn small file-pick">
            Wybierz pliki
            <input
              type="file"
              multiple
              accept=".pdf,image/*,.txt,.doc,.docx,.odt,.msg,.eml"
              onChange={(e) => {
                addFiles([...(e.target.files ?? [])]);
                e.target.value = ""; // the same file can be picked again after removing it
              }}
            />
          </label>
          {files.map((f, i) => (
            <span key={i} className="file">
              {f.name}
              <button type="button" className="file-x" aria-label={`Usuń ${f.name}`} onClick={() => setFiles((all) => all.filter((x) => x !== f))}>
                ✕
              </button>
            </span>
          ))}
          {!files.length && <span className="muted">albo upuść je tutaj</span>}
        </div>
      </div>
      {open.length > 0 && (
        <fieldset>
          <legend>Na które pisma to odpowiedź</legend>
          {open.map((d) => (
            <label key={d.id} className="radio">
              <input type="checkbox" checked={!skipped.includes(d.id)} onChange={(e) => setSkipped((s) => (e.target.checked ? s.filter((x) => x !== d.id) : [...s, d.id]))} />
              <span>
                {d.label} (termin {formatDate(d.due)})
              </span>
            </label>
          ))}
          <div className="muted">Odznacz, gdy pismo tylko informuje, że sprawa jest w toku. Termin będzie wtedy biegł dalej.</div>
        </fieldset>
      )}
      <details className="more" open={moreOpen}>
        <summary>Więcej: inne daty{outgoing && people.length > 0 ? ", nadawca" : ""}</summary>
        <div className="more-body">
          {(outgoing || kind === "response") && (
            <div className="row">
              {kind === "response" ? (
                <label className="field">
                  <span>Data na piśmie (gdy inna)</span>
                  <input type="date" value={letterDate} max={date} onChange={(e) => setLetterDate(e.target.value)} />
                </label>
              ) : (
                <label className="field">
                  <span>Spółdzielnia datuje je na (gdy inaczej)</span>
                  <input type="date" value={registeredDate} onChange={(e) => setRegisteredDate(e.target.value)} />
                </label>
              )}
              {outgoing && people.length > 0 && (
                <label className="field">
                  <span>Nadawca</span>
                  <select value={senderId} onChange={(e) => setSenderId(e.target.value)}>
                    <option value="">—</option>
                    {people.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name} ({ROLE_LABEL[p.role]})
                      </option>
                    ))}
                  </select>
                </label>
              )}
            </div>
          )}
          <label className="radio">
            <input type="checkbox" checked={dateApprox} onChange={(e) => setDateApprox(e.target.checked)} />
            Data przybliżona (np. pisma brak, datę znam z odpowiedzi)
          </label>
        </div>
      </details>
      {outgoing && !event && (
        <fieldset>
          <legend>Termin odpowiedzi</legend>
          {rule && (
            <label className="radio">
              <input type="radio" name={modeName} checked={mode === "rule"} onChange={() => setMode("rule")} />
              Z regulaminu: {plCount(rule)} ({rule.source})
            </label>
          )}
          {!rule && (organOf(kind, addressee || undefined) === "council" || addressee === "assembly") && (
            <div className="muted">Nie zapisano, ile czasu ma ten organ. Regułę ze statutu ustawisz w Regulaminach.</div>
          )}
          <label className="radio">
            <input type="radio" name={modeName} checked={mode === "days"} onChange={() => setMode("days")} />
            Liczba dni:
            <input type="number" aria-label="Liczba dni" min={1} style={{ width: 90 }} value={days} onFocus={() => setMode("days")} onChange={(e) => setDays(e.target.value)} />
          </label>
          <label className="radio">
            <input type="radio" name={modeName} checked={mode === "date"} onChange={() => setMode("date")} />
            Konkretna data:
            <input type="date" aria-label="Data terminu" style={{ width: 170 }} value={due} onFocus={() => setMode("date")} onChange={(e) => setDue(e.target.value)} />
          </label>
          <label className="radio">
            <input type="radio" name={modeName} checked={mode === "none"} onChange={() => setMode("none")} />
            Bez terminu (ustawię później)
          </label>
          {(mode === "days" || mode === "date") && (
            <div className="row">
              <label className="field">
                <span>Podstawa</span>
                <select value={basis} onChange={(e) => setBasis(e.target.value as DeadlineBasis)}>
                  {(Object.keys(BASIS_LABEL) as DeadlineBasis[]).map((b) => (
                    <option key={b} value={b}>
                      {BASIS_LABEL[b]}
                    </option>
                  ))}
                </select>
              </label>
              <label className="field">
                <span>Źródło (opcjonalnie)</span>
                <input type="text" value={source} placeholder="np. Statut § 12 ust. 3" onChange={(e) => setSource(e.target.value)} />
              </label>
            </div>
          )}
          <div className="muted">
            {preview
              ? `Czas na odpowiedź do ${formatDate(preview)}.`
              : mode === "none" || (mode === "days" && !days) || (mode === "date" && !due)
                ? "Sprawa będzie oznaczona „bez terminu”, dopóki go nie ustawisz."
                : ""}{" "}
            Koniec w sobotę lub święto przesuwa się na następny dzień roboczy.
          </div>
        </fieldset>
      )}
      {error && <div className="error" role="alert">{error}</div>}
      <div className="actions">
        <CancelButton />
        <button className="btn primary" disabled={busy || !validDate} onClick={save}>
          {busy ? "Zapisywanie…" : "Zapisz"}
        </button>
      </div>
    </Modal>
  );
}

export function DeadlineForm({
  c,
  deadline,
  today,
  onClose,
  onSaved,
}: {
  c: Case;
  deadline?: Deadline;
  today: string;
  onClose: () => void;
  onSaved: () => void;
}) {
  const lastOutgoing = [...c.events].reverse().find((e) => OUTGOING_KINDS.includes(e.kind));
  const [party, setParty] = useState<Party>(deadline?.party ?? "coop");
  const [label, setLabel] = useState(deadline?.label ?? (lastOutgoing ? `Odpowiedź na: ${lastOutgoing.title}` : ""));
  const [fromEventId, setFromEventId] = useState(deadline?.fromEventId ?? lastOutgoing?.id ?? "");
  const [days, setDays] = useState("");
  const [due, setDue] = useState(deadline?.due ?? "");
  const [basis, setBasis] = useState<DeadlineBasis>(deadline?.basis ?? "manual");
  const [source, setSource] = useState(deadline?.source ?? "");
  const [isReply, setIsReply] = useState((deadline?.type ?? (lastOutgoing ? "reply" : "task")) === "reply");
  const [moved, setMoved] = useState(false);
  const [movedOn, setMovedOn] = useState(today);
  const { busy, error, run } = useSubmit();
  const from = c.events.find((e) => e.id === fromEventId)?.date ?? today;
  const computed = Number(days) > 0 ? deadlineFrom(from, Number(days)) : isValidDate(due) ? due : null;
  const changesDue = !!deadline && !!computed && computed !== deadline.due;

  const save = () =>
    run(async () => {
      if (deadline) {
        const move = changesDue && moved && isValidDate(movedOn) ? { movedOn } : {};
        await action("updateDeadline", { caseId: c.id, deadlineId: deadline.id, patch: { label, due: computed ?? deadline.due, basis, source, ...move } });
      } else {
        await action("addDeadline", {
          caseId: c.id,
          deadline: {
            party,
            type: party === "coop" && isReply ? "reply" : "task",
            label,
            fromEventId: fromEventId || undefined,
            ...(Number(days) > 0 ? { days: Number(days) } : { due }),
            basis,
            source,
          },
        });
      }
      onSaved();
    });
  const patch = (p: object) =>
    run(async () => {
      await action("updateDeadline", { caseId: c.id, deadlineId: deadline!.id, patch: p });
      onSaved();
    });

  return (
    <Modal title={deadline ? "Termin" : "Nowy termin"} onClose={onClose}>
      {!deadline && (
        <div className="row">
          <label className="field">
            <span>Kto ma działać</span>
            <select value={party} onChange={(e) => setParty(e.target.value as Party)}>
              <option value="coop">Spółdzielnia</option>
              <option value="me">Ja</option>
            </select>
          </label>
          <label className="field">
            <span>Liczony od zdarzenia</span>
            <select value={fromEventId} onChange={(e) => setFromEventId(e.target.value)}>
              <option value="">— od dziś —</option>
              {c.events.map((e) => (
                <option key={e.id} value={e.id}>
                  {e.date} {e.title}
                </option>
              ))}
            </select>
          </label>
        </div>
      )}
      <label className="field">
        <span>Opis</span>
        <input type="text" value={label} onChange={(e) => setLabel(e.target.value)} placeholder="np. Odpowiedź na zgłoszenie" />
      </label>
      <div className="row">
        <label className="field">
          <span>Liczba dni od {formatDate(from)}</span>
          <input type="number" min={1} value={days} onChange={(e) => setDays(e.target.value)} />
        </label>
        <label className="field">
          <span>albo data</span>
          <input type="date" value={due} onChange={(e) => (setDue(e.target.value), setDays(""))} />
        </label>
      </div>
      <div className="row">
        <label className="field">
          <span>Podstawa</span>
          <select value={basis} onChange={(e) => setBasis(e.target.value as DeadlineBasis)}>
            {(Object.keys(BASIS_LABEL) as DeadlineBasis[]).map((b) => (
              <option key={b} value={b}>
                {BASIS_LABEL[b]}
              </option>
            ))}
          </select>
        </label>
        <label className="field">
          <span>Źródło</span>
          <input type="text" value={source} placeholder="np. Regulamin § 4" onChange={(e) => setSource(e.target.value)} />
        </label>
      </div>
      {!deadline && party === "coop" && (
        <label className="radio">
          <input type="checkbox" checked={isReply} onChange={(e) => setIsReply(e.target.checked)} />
          To termin odpowiedzi na pismo (spełni go następna odpowiedź spółdzielni)
        </label>
      )}
      {computed && <div className="muted">Termin: {formatDate(computed)}</div>}
      {changesDue && deadline?.party === "coop" && (
        <div className="row" style={{ alignItems: "end" }}>
          <label className="radio" style={{ flex: "2 1 220px" }}>
            <input type="checkbox" checked={moved} onChange={(e) => setMoved(e.target.checked)} />
            Spółdzielnia przesunęła termin (stary {formatDate(deadline.due)} zostaje w historii)
          </label>
          {moved && (
            <label className="field">
              <span>Przesunięty dnia</span>
              <input type="date" value={movedOn} onChange={(e) => setMovedOn(e.target.value)} />
            </label>
          )}
        </div>
      )}
      {!!deadline?.history?.length && (
        <div className="muted">
          Wcześniej obiecane: {deadline.history.map((h) => `${formatDate(h.due)}${h.movedOn > h.due ? " (minął)" : ""}`).join(" → ")} → {formatDate(deadline.due)}
        </div>
      )}
      {error && <div className="error" role="alert">{error}</div>}
      <div className="actions">
        {deadline && (
          <>
            <button
              className="btn danger spacer"
              onClick={async () => {
                if (!(await ask({ title: "Usunąć ten termin?", text: `„${deadline.label}”. Termin nie trafia do kosza.`, yes: "Usuń termin", danger: true }))) return;
                await run(async () => {
                  await action("deleteDeadline", { caseId: c.id, deadlineId: deadline.id });
                  onSaved();
                });
              }}
            >
              Usuń
            </button>
            {deadline.doneAt || deadline.dropped ? (
              <button className="btn" onClick={() => patch({ doneAt: null, dropped: false })}>
                Otwórz ponownie
              </button>
            ) : (
              <>
                <button className="btn" onClick={() => patch({ dropped: true })}>
                  Nieaktualny
                </button>
                <button className="btn" onClick={() => patch({ doneAt: today })}>
                  ✓ Spełniony dziś
                </button>
              </>
            )}
          </>
        )}
        <CancelButton />
        <button className="btn primary" disabled={busy || !label.trim() || (!deadline && !computed)} onClick={save}>
          Zapisz
        </button>
      </div>
    </Modal>
  );
}

export function PersonForm({ person, people, onClose, onSaved }: { person?: Person; people: Person[]; onClose: () => void; onSaved: () => void }) {
  const [name, setName] = useState(person?.name ?? "");
  const [role, setRole] = useState<PersonRole>(person?.role ?? "member");
  const [proxyFor, setProxyFor] = useState(person?.proxyFor ?? "");
  const [proxyScope, setProxyScope] = useState(person?.proxyScope ?? "");
  const [note, setNote] = useState(person?.note ?? "");
  const [address, setAddress] = useState(person?.address ?? "");
  const { busy, error, run } = useSubmit();
  const members = people.filter((p) => p.id !== person?.id);
  const save = () =>
    run(async () => {
      await action("savePerson", { id: person?.id, name, role, proxyFor: role === "proxy" ? proxyFor || null : null, proxyScope: role === "proxy" ? proxyScope : null, address, note });
      onSaved();
    });
  return (
    <Modal title={person ? person.name : "Nowa osoba"} onClose={onClose}>
      <div className="row">
        <label className="field">
          <span>Imię i nazwisko</span>
          <input type="text" value={name} autoFocus onChange={(e) => setName(e.target.value)} />
        </label>
        <label className="field">
          <span>Rola</span>
          <select value={role} onChange={(e) => setRole(e.target.value as PersonRole)}>
            {(Object.keys(ROLE_LABEL) as PersonRole[]).map((r) => (
              <option key={r} value={r}>
                {ROLE_LABEL[r]}
              </option>
            ))}
          </select>
        </label>
      </div>
      {role === "proxy" && (
        <>
          <label className="field">
            <span>Pełnomocnik członka</span>
            <select value={proxyFor} onChange={(e) => setProxyFor(e.target.value)}>
              <option value="">—</option>
              {members.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
          </label>
          <label className="field">
            <span>Zakres pełnomocnictwa (jak w dokumencie)</span>
            <input type="text" value={proxyScope} placeholder="np. czynności administracyjne dot. lokalu nr 3" onChange={(e) => setProxyScope(e.target.value)} />
          </label>
        </>
      )}
      <label className="field">
        <span>Adres i kontakt (do nagłówka pism)</span>
        <input type="text" value={address} onChange={(e) => setAddress(e.target.value)} />
      </label>
      <label className="field">
        <span>Notatka</span>
        <input type="text" value={note} onChange={(e) => setNote(e.target.value)} />
      </label>
      {error && <div className="error" role="alert">{error}</div>}
      <div className="actions">
        {person && (
          <button
            className="btn danger spacer"
            onClick={async () => {
              if (!(await ask({ title: `Usunąć: ${person.name}?`, text: "Pisma tej osoby zostaną bez nadawcy.", yes: "Usuń osobę", danger: true }))) return;
              await run(async () => {
                await action("deletePerson", { id: person.id });
                onSaved();
              });
            }}
          >
            Usuń
          </button>
        )}
        <CancelButton />
        <button className="btn primary" disabled={busy || !name.trim()} onClick={save}>
          Zapisz
        </button>
      </div>
    </Modal>
  );
}

/** Puts a letter into another case too, or just links two cases. */
export function LinkForm({ c, cases, event, onClose, onSaved }: { c: Case; cases: Case[]; event?: CaseEvent; onClose: () => void; onSaved: () => void }) {
  const others = cases.filter((x) => x.id !== c.id && !(event?.linkId && x.events.some((e) => e.linkId === event.linkId)));
  const [otherId, setOtherId] = useState(others[0]?.id ?? 0);
  const { busy, error, run } = useSubmit();
  const save = () =>
    run(async () => {
      if (event) await action("shareEvent", { caseId: c.id, eventId: event.id, otherCaseId: otherId });
      else await action("linkCases", { caseId: c.id, otherCaseId: otherId });
      onSaved();
    });
  return (
    <Modal title={event ? "To samo pismo w innej sprawie" : "Powiąż sprawę"} onClose={onClose}>
      <p className="muted" style={{ marginTop: 0 }}>
        {event
          ? `„${event.title}” trafi też do wybranej sprawy, z tymi samymi plikami. Poprawki daty, sygnatury czy plików zmienią oba miejsca; analiza zostaje osobna w każdej sprawie.`
          : "Sprawy będą widoczne jedna przy drugiej."}
      </p>
      <label className="field">
        <span>Sprawa</span>
        <select value={otherId} onChange={(e) => setOtherId(Number(e.target.value))}>
          {others.map((x) => (
            <option key={x.id} value={x.id}>
              #{x.id} {x.title}
            </option>
          ))}
        </select>
      </label>
      {error && <div className="error" role="alert">{error}</div>}
      <div className="actions">
        <CancelButton />
        <button className="btn primary" disabled={busy || !otherId} onClick={save}>
          {event ? "Dodaj do sprawy" : "Powiąż"}
        </button>
      </div>
    </Modal>
  );
}
