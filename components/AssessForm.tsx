"use client";
import { useState } from "react";
import { askedPoints } from "@/lib/assess";
import { formatDate } from "@/lib/dates";
import { DECISION_LABEL, GAP_LABEL, SIGNER_LABEL, type Case, type CaseEvent, type Decision, type Gap, type Signer } from "@/lib/types";
import { action } from "./api";
import { FileViewer } from "./FileViewer";
import { CancelButton, Modal, useSubmit } from "./forms";

type Answer = "yes" | "partly" | Gap;

/** One choice instead of two: how far the point is settled and, when it is not, why. */
const ANSWERS: [Answer | "no", string][] = [["yes", "załatwiony"], ["partly", "załatwiony częściowo"], ["no", "niezałatwiony"], ...(Object.entries(GAP_LABEL) as [Gap, string][])];

interface Row {
  key: number;
  /** Its place in the saved analysis, to keep what the form does not show. */
  from?: number;
  point: string;
  answer: Answer | "no" | "";
}

const YES_NO = { "": "nie wiem", yes: "tak", no: "nie" } as const;
type YesNo = keyof typeof YES_NO;
const toYesNo = (x?: boolean): YesNo => (x === undefined ? "" : x ? "yes" : "no");
const fromYesNo = (x: YesNo) => (x ? x === "yes" : undefined);

function YesNoSelect({ label, value, onChange }: { label: string; value: YesNo; onChange: (v: YesNo) => void }) {
  return (
    <label className="field">
      <span>{label}</span>
      <select value={value} onChange={(e) => onChange(e.target.value as YesNo)}>
        {(Object.keys(YES_NO) as YesNo[]).map((k) => (
          <option key={k} value={k}>
            {YES_NO[k]}
          </option>
        ))}
      </select>
    </label>
  );
}

/** Reading a reply without Claude: what it settles, who signed it, what it promises. Everything may stay empty; the reply then counts as read. */
export function AssessForm({ c, e, onClose, onSaved }: { c: Case; e: CaseEvent; onClose: () => void; onSaved: () => void }) {
  const old = e.analysis;
  const [rows, setRows] = useState<Row[]>(() =>
    old?.points?.length
      ? old.points.map((p, i) => ({ key: i, from: i, point: p.point, answer: p.answered === "yes" ? "yes" : (p.gap ?? p.answered) }))
      : askedPoints(c, e).map((point, i) => ({ key: i, point, answer: "" })),
  );
  const [next, setNext] = useState(rows.length);
  const [summary, setSummary] = useState(old?.summary ?? "");
  const [decision, setDecision] = useState<Decision | "">(old?.decision ?? "");
  const [signer, setSigner] = useState<Signer | "">(old?.formal?.signer ?? "");
  const [signedBy, setSignedBy] = useState(old?.formal?.signedBy ?? "");
  const [appeal, setAppeal] = useState<YesNo>(toYesNo(old?.formal?.appealInstruction));
  const [reasons, setReasons] = useState<YesNo>(toYesNo(old?.formal?.justification));
  const [promises, setPromises] = useState<{ key: number; label: string; due: string }[]>([]);
  const { busy, error, run } = useSubmit();
  const patchRow = (key: number, x: Partial<Row>) => setRows((all) => all.map((r) => (r.key === key ? { ...r, ...x } : r)));
  const patchPromise = (key: number, x: { label?: string; due?: string }) => setPromises((all) => all.map((r) => (r.key === key ? { ...r, ...x } : r)));
  const newKey = () => {
    setNext((n) => n + 1);
    return next;
  };
  const unanswered = rows.filter((r) => r.point.trim() && !r.answer).length;
  const halfPromise = promises.some((p) => !p.label.trim() !== !p.due);

  const save = () =>
    run(async () => {
      const points = rows
        .filter((r) => r.point.trim() && r.answer)
        .map((r) => {
          const gap = r.answer in GAP_LABEL ? (r.answer as Gap) : undefined;
          // The gap of a partly settled point stays when only that much was known before.
          const kept = r.from === undefined ? undefined : old!.points![r.from];
          return { ...kept, point: r.point.trim(), answered: gap ? (kept?.gap === gap ? kept.answered : "no") : (r.answer as "yes" | "partly" | "no"), gap };
        });
      const formal = { signer: signer || undefined, signedBy, appealInstruction: fromYesNo(appeal), justification: fromYesNo(reasons) };
      await action("saveAnalysis", {
        caseId: c.id,
        eventId: e.id,
        analysis: {
          summary,
          points: points.length ? points : undefined,
          decision: decision || undefined,
          formal: signer || signedBy.trim() || appeal || reasons ? formal : undefined,
          issues: old?.issues,
          excuses: old?.excuses,
          nextStep: old?.nextStep,
          commitments: promises.filter((p) => p.label.trim() && p.due).map((p) => ({ label: p.label.trim(), due: p.due })),
        },
      });
      onSaved();
    });

  return (
    <Modal title="Oceń odpowiedź" onClose={onClose} size={e.files.length ? "split" : undefined}>
      {e.files.length > 0 && <FileViewer files={e.files} />}
      <div className="split-form">
        <p className="muted" style={{ marginTop: 0 }}>
          {e.title}, otrzymano {formatDate(e.date)}. Wypełnij tyle, ile wiesz. Od tego zależy, jakie pismo Cerber zaproponuje dalej. Pusty formularz oznacza odpowiedź jako przeczytaną.
        </p>
        <fieldset>
          <legend>Czego żądałem i co mi odpowiedziano</legend>
          {rows.map((r) => (
            <div key={r.key} className="point-row">
              <input type="text" aria-label="Punkt" value={r.point} placeholder="np. termin naprawy" onChange={(x) => patchRow(r.key, { point: x.target.value })} />
              <select aria-label={`Ocena: ${r.point || "nowy punkt"}`} value={r.answer} onChange={(x) => patchRow(r.key, { answer: x.target.value as Row["answer"] })}>
                <option value="">wybierz ocenę</option>
                {ANSWERS.map(([k, l]) => (
                  <option key={k} value={k}>
                    {l}
                  </option>
                ))}
              </select>
              <button type="button" className="file-x" aria-label={`Usuń punkt ${r.point}`} onClick={() => setRows((all) => all.filter((x) => x.key !== r.key))}>
                ✕
              </button>
            </div>
          ))}
          <button type="button" className="btn small" style={{ justifySelf: "start" }} onClick={() => setRows((all) => [...all, { key: newKey(), point: "", answer: "" }])}>
            + Punkt
          </button>
          {unanswered > 0 && <div className="muted">Punkty bez oceny nie zostaną zapisane: {unanswered}.</div>}
        </fieldset>
        <div className="row">
          <label className="field">
            <span>Co rozstrzyga</span>
            <select value={decision} onChange={(x) => setDecision(x.target.value as Decision | "")}>
              <option value="">nie wiem</option>
              {(Object.keys(DECISION_LABEL) as Decision[]).map((k) => (
                <option key={k} value={k}>
                  {DECISION_LABEL[k]}
                </option>
              ))}
            </select>
          </label>
          <label className="field">
            <span>Kto podpisał</span>
            <select value={signer} onChange={(x) => setSigner(x.target.value as Signer | "")}>
              <option value="">nie wiem</option>
              {(Object.keys(SIGNER_LABEL) as Signer[]).map((k) => (
                <option key={k} value={k}>
                  {SIGNER_LABEL[k]}
                </option>
              ))}
            </select>
          </label>
        </div>
        <div className="row">
          <label className="field">
            <span>Podpis jak na piśmie</span>
            <input type="text" value={signedBy} placeholder="np. Prezes Zarządu" onChange={(x) => setSignedBy(x.target.value)} />
          </label>
          <YesNoSelect label="Jest pouczenie o odwołaniu" value={appeal} onChange={setAppeal} />
          <YesNoSelect label="Jest uzasadnienie" value={reasons} onChange={setReasons} />
        </div>
        {(decision === "refused" || decision === "partly") && (signer === "board" || signer === "council") && (
          <div className="muted">To odmowa organu. Jeśli w Regulaminach zapisano czas na odwołanie, Cerber doda Twój termin.</div>
        )}
        <fieldset>
          <legend>Co i do kiedy obiecano</legend>
          {promises.map((p) => (
            <div key={p.key} className="point-row">
              <input type="text" aria-label="Obietnica" value={p.label} placeholder="np. wymiana pionu" onChange={(x) => patchPromise(p.key, { label: x.target.value })} />
              <input type="date" aria-label="Termin obietnicy" value={p.due} onChange={(x) => patchPromise(p.key, { due: x.target.value })} />
              <button type="button" className="file-x" aria-label={`Usuń obietnicę ${p.label}`} onClick={() => setPromises((all) => all.filter((x) => x.key !== p.key))}>
                ✕
              </button>
            </div>
          ))}
          <button type="button" className="btn small" style={{ justifySelf: "start" }} onClick={() => setPromises((all) => [...all, { key: newKey(), label: "", due: "" }])}>
            + Obietnica
          </button>
          {halfPromise && <div className="muted">Obietnica potrzebuje opisu i daty, żeby Cerber mógł jej pilnować.</div>}
        </fieldset>
        <label className="field">
          <span>Notatka dla siebie (nie trafia do pism)</span>
          <textarea rows={3} value={summary} onChange={(x) => setSummary(x.target.value)} />
        </label>
        {error && <div className="error" role="alert">{error}</div>}
        <div className="actions">
          <CancelButton />
          <button className="btn primary" disabled={busy || halfPromise} onClick={save}>
            Zapisz ocenę
          </button>
        </div>
      </div>
    </Modal>
  );
}
