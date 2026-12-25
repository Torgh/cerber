"use client";
import { useState } from "react";
import { missingData } from "@/lib/complete";
import { formatDate } from "@/lib/dates";
import { TOPICS } from "@/lib/topics";
import { ADDRESSEE_LABEL, DECISION_LABEL, GAP_LABEL, SIGNER_LABEL, type Addressee, type Case, type Decision, type Gap, type Signer } from "@/lib/types";
import { action } from "./api";
import { Modal, useSubmit } from "./forms";

function Pick<T extends string>({ label, hint, value, options, onChange }: { label: string; hint?: string; value: T | ""; options: [T, string][]; onChange: (v: T | "") => void }) {
  return (
    <label className="field">
      <span>
        {label}
        {hint && <span className="muted"> · {hint}</span>}
      </span>
      <select value={value} onChange={(e) => onChange(e.target.value as T | "")}>
        <option value="">nie wiem, zostaw puste</option>
        {options.map(([k, l]) => (
          <option key={k} value={k}>
            {l}
          </option>
        ))}
      </select>
    </label>
  );
}

const entries = <T extends string>(labels: Record<T, string>) => Object.entries(labels) as [T, string][];
const ORGANS = entries(ADDRESSEE_LABEL).filter(([k]) => k !== "external");

/** Fills the gaps of an older case: what Cerber proposes is already chosen, the user corrects and approves it. */
export function CompleteForm({ c, onClose, onSaved }: { c: Case; onClose: () => void; onSaved: () => void }) {
  const [todo] = useState(() => missingData(c));
  const [topic, setTopic] = useState(todo.topic ?? "");
  const [urgent, setUrgent] = useState(true);
  const [to, setTo] = useState<Record<string, Addressee | "">>(() => Object.fromEntries(todo.letters.map((x) => [x.event.id, x.guess ?? ""])));
  const [signer, setSigner] = useState<Signer | "">(todo.reply?.signer?.guess ?? "");
  const [decision, setDecision] = useState<Decision | "">(todo.reply?.decision?.guess ?? "");
  const [gaps, setGaps] = useState<Record<number, Gap | "">>(() => Object.fromEntries((todo.reply?.points ?? []).map((p) => [p.index, p.guess ?? ""])));
  const { busy, error, run } = useSubmit();
  const chosen = <V extends string>(x: Record<string, V | "">) => Object.fromEntries(Object.entries(x).filter(([, v]) => v));
  const save = () =>
    run(async () => {
      const r = todo.reply;
      await action("completeCase", {
        caseId: c.id,
        input: {
          topic: topic || undefined,
          urgent: todo.urgent ? urgent : undefined,
          addressees: chosen(to),
          reply: r && { eventId: r.event.id, signer: signer || undefined, decision: decision || undefined, gaps: chosen(gaps) },
        },
      });
      onSaved();
    });
  return (
    <Modal title="Uzupełnij dane sprawy" onClose={onClose}>
      <p className="muted" style={{ marginTop: 0 }}>
        Wartości zaproponował Cerber na podstawie zapisanych treści. Popraw je, jeśli są błędne. Zapisane terminy się nie zmienią.
      </p>
      {todo.topic && <Pick label="Temat (od niego zależą przepisy w pismach)" value={topic} onChange={setTopic} options={TOPICS.map((t) => [t.key, t.label])} />}
      {todo.urgent && (
        <label className="radio">
          <input type="checkbox" checked={urgent} onChange={(e) => setUrgent(e.target.checked)} />
          <span>
            Pilne: zagrożenie dla ludzi lub mienia <span className="muted">· sprawa trafi na górę listy</span>
          </span>
        </label>
      )}
      {todo.letters.map(({ event }) => (
        <Pick key={event.id} label={`Adresat: ${event.title}`} hint={formatDate(event.date)} value={to[event.id]} onChange={(v) => setTo((x) => ({ ...x, [event.id]: v }))} options={ORGANS} />
      ))}
      {todo.reply && (
        <fieldset>
          <legend>Odpowiedź z {formatDate(todo.reply.event.date)}</legend>
          <div className="row">
            {todo.reply.signer && <Pick label="Kto podpisał" value={signer} onChange={setSigner} options={entries(SIGNER_LABEL)} />}
            {todo.reply.decision && <Pick label="Co rozstrzyga" value={decision} onChange={setDecision} options={entries(DECISION_LABEL)} />}
          </div>
          {todo.reply.points.map((p) => (
            <Pick key={p.index} label={p.point} hint={p.note} value={gaps[p.index]} onChange={(v) => setGaps((x) => ({ ...x, [p.index]: v }))} options={entries(GAP_LABEL)} />
          ))}
        </fieldset>
      )}
      {error && <div className="error">{error}</div>}
      <div className="actions">
        <button className="btn" onClick={onClose}>
          Anuluj
        </button>
        <button className="btn primary" disabled={busy} onClick={save}>
          Zatwierdź
        </button>
      </div>
    </Modal>
  );
}
