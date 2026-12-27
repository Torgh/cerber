"use client";
import { useEffect, useRef, useState } from "react";
import { formatDate, plural, today as todayIso } from "@/lib/dates";
import { letterBody } from "@/lib/letters";
import { packagePlan } from "@/lib/package";
import { emptyFields, presend } from "@/lib/presend";
import type { Case, Db, Draft } from "@/lib/types";
import { action, fileUrl, upload } from "./api";
import { Checks } from "./Checks";
import { useSubmit } from "./forms";
import * as I from "./icons";
import { Citations, DraftEditor, SendForm } from "./letters";
import { Menu } from "./Menu";

/** When the letter was sent, or that it still waits. */
export function draftState(d: Draft): string {
  if (d.sentAt) return `wysłany ${formatDate(d.sentAt)}`;
  return `${formatDate(d.at.slice(0, 10))} · ${d.auto && !d.editedAt ? "przygotowany przez Cerbera, sprawdź" : "do wysłania"}`;
}

/** The letter with its empty places marked. */
function Paper({ body }: { body: string }) {
  const gaps = emptyFields(body);
  return (
    <article className="paper" aria-label="Treść pisma">
      {body.split(/(\[[^\]\n]+\])/).map((x, i) => (gaps.includes(x) ? <mark key={i}>{x}</mark> : x))}
    </article>
  );
}

/** One letter on the whole width of the case: read it, check it, send it, and only then note that it is sent. */
export function DraftView({
  db,
  c,
  d,
  today,
  copied,
  copy,
  mailFrom,
  onBack,
  onSent,
  reload,
}: {
  db: Db;
  c: Case;
  d: Draft;
  today: string;
  copied: string | null;
  copy: (text: string) => Promise<void>;
  mailFrom: string | null;
  onBack: () => void;
  /** Opens the form that notes a letter sent outside Cerber. */
  onSent: () => void;
  reload: () => Promise<void>;
}) {
  const [editing, setEditing] = useState(false);
  const [sending, setSending] = useState(false);
  const heading = useRef<HTMLHeadingElement>(null);
  const { busy, error, run } = useSubmit();
  useEffect(() => {
    heading.current?.closest(".detail")?.scrollTo(0, 0);
    heading.current?.focus({ preventScroll: true });
  }, []);

  const checks = d.sentAt ? [] : presend(db, c, d, today);
  const todo = checks.filter((x) => x.level !== "ok").length;
  const body = letterBody(d.body, d.sentAt ?? todayIso());
  const url = `/api/drafts/${c.id}/${d.id}`;
  const blank = !d.sentAt && emptyFields(d.body).length > 0;
  const plan = packagePlan(db, c, d);
  const enclosed = plan.files.length > 0 || plan.chronologies.length > 0;
  /** The one thing to do now: fill it in, send it, or print it with what goes along. */
  const main = blank ? "edit" : mailFrom && !d.sentAt ? "mail" : enclosed ? "pdf" : "print";
  const style = (x: typeof main) => `btn${main === x ? " primary" : ""}`;
  const change = (fn: () => Promise<unknown>) =>
    run(async () => {
      await fn();
      await reload();
    });

  return (
    <>
      <div>
        <button className="btn small" onClick={onBack}>
          <I.Back size={16} /> Wróć do sprawy
        </button>
      </div>
      <header className="letter-head">
        <div>
          <div className="muted">
            #{c.id} {c.title}
          </div>
          <h1 ref={heading} tabIndex={-1}>
            {d.title}
          </h1>
          <div className={d.sentAt ? "muted" : "tone-soon"}>{draftState(d)}</div>
        </div>
        <Menu
          label={`Działania: ${d.title}`}
          items={[
            { label: copied === body ? "Skopiowano" : "Kopiuj treść", run: () => void copy(body) },
            {
              label: "Usuń projekt",
              danger: true,
              run: () =>
                void run(async () => {
                  await action("deleteDraft", { caseId: c.id, draftId: d.id });
                  onBack();
                  await reload();
                }),
            },
          ]}
        />
      </header>
      {error && <div className="error" role="alert">{error}</div>}
      <div className="letter-cols">
        <Paper body={body} />
        <aside className="letter-side" aria-label="Wysyłka pisma">
          {!d.sentAt && (
            <section className="panel">
              <h2>1. Sprawdź</h2>
              <p className={todo ? "tone-soon" : "tone-ok"}>{todo ? `Do sprawdzenia: ${todo} ${plural(todo, "rzecz", "rzeczy", "rzeczy")}` : "Wszystko sprawdzone"}</p>
              <Checks items={checks} />
              <Citations body={body} rules={db.rules} />
              <button className={style("edit")} onClick={() => setEditing(true)}>
                {blank ? "Uzupełnij puste miejsca" : "Edytuj pismo"}
              </button>
            </section>
          )}
          <section className="panel">
            <h2>{d.sentAt ? "Pismo" : "2. Wydrukuj lub wyślij"}</h2>
            {!!d.also?.length && <p className="muted">Dotyczy też spraw: {d.also.map((id) => `#${id}`).join(", ")}. {d.sentAt ? "" : "Po wysłaniu pismo trafi także tam."}</p>}
            {(!!d.files?.length || !d.sentAt) && (
              <div className="files" style={{ margin: 0 }}>
                {d.files?.map((f) => (
                  <span key={f.id} className="file">
                    <a href={fileUrl(f.id)} target="_blank" rel="noreferrer">
                      <I.Clip size={14} /> {f.name}
                    </a>
                    {!d.sentAt && (
                      <button className="file-x" aria-label={`Usuń ${f.name}`} onClick={() => void change(() => action("removeDraftFile", { caseId: c.id, draftId: d.id, fileId: f.id }))}>
                        ✕
                      </button>
                    )}
                  </span>
                ))}
                {!d.sentAt && (
                  <label className="btn small file-pick">
                    + Załącznik
                    <input
                      type="file"
                      multiple
                      disabled={busy}
                      onChange={(e) => {
                        const files = [...(e.target.files ?? [])];
                        e.target.value = "";
                        if (files.length) void change(() => upload("attachDraftFiles", { caseId: c.id, draftId: d.id }, files));
                      }}
                    />
                  </label>
                )}
              </div>
            )}
            {mailFrom && !d.sentAt && (
              <button className={style("mail")} disabled={blank} onClick={() => setSending(true)}>
                <I.Send size={14} /> Wyślij e-mailem…
              </button>
            )}
            <a className={style("print")} href={url} target="_blank" rel="noreferrer">
              Drukuj samo pismo
            </a>
            {blank ? (
              <p className="muted">PDF i e-mail będą dostępne, gdy uzupełnisz puste miejsca.</p>
            ) : (
              <a className={style("pdf")} href={`${url}?format=pdf`} title={plan.chronologies.length ? "Także wcześniejsza korespondencja i przebieg sprawy" : undefined}>
                {enclosed ? "PDF z załącznikami" : "Pobierz PDF"}
              </a>
            )}
            <div className="toolbar">
              <a className="btn small" href={`${url}?format=docx`} title="Do edycji w Wordzie">
                Word
              </a>
              {!blank && (
                <a className="btn small" href={`${url}?format=eml`} title="Gotowy e-mail z tym plikiem, do otwarcia w programie pocztowym">
                  Otwórz w poczcie
                </a>
              )}
              {d.group && (
                <a className="btn small" href={`${url}?format=signatures`} target="_blank" rel="noreferrer" title="Arkusz do druku, na podpisy sąsiadów">
                  Lista podpisów
                </a>
              )}
            </div>
          </section>
          {!d.sentAt && (
            <section className="panel">
              <h2>3. Zapisz wysyłkę</h2>
              <p className="muted">Gdy pismo wyjdzie poza Cerberem, podaj datę złożenia lub doręczenia. Od niej liczy się termin odpowiedzi.</p>
              <button className="btn" onClick={onSent}>
                Oznacz jako wysłane
              </button>
            </section>
          )}
        </aside>
      </div>
      {sending && mailFrom && (
        <SendForm
          db={db}
          c={c}
          d={d}
          today={today}
          from={mailFrom}
          onClose={() => setSending(false)}
          onSent={async () => {
            setSending(false);
            onBack();
            await reload();
          }}
        />
      )}
      {editing && (
        <DraftEditor
          db={db}
          c={c}
          d={d}
          today={today}
          onClose={() => setEditing(false)}
          onSaved={async () => {
            setEditing(false);
            await reload();
          }}
        />
      )}
    </>
  );
}
