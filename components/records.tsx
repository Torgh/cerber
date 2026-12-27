"use client";
import { useState } from "react";
import { formatDate } from "@/lib/dates";
import { claimTotal, costsOf, money, observationsOf, parseMoney, SUIT_SOURCE } from "@/lib/records";
import { COST_LABEL, type Case, type CostKind, type Deadline } from "@/lib/types";
import { action, fileUrl, upload } from "./api";
import { Fold } from "./Fold";
import { CancelButton, Modal, useSubmit } from "./forms";
import * as I from "./icons";

interface FormProps {
  c: Case;
  today: string;
  onClose: () => void;
  onSaved: () => void;
}

/** A phone call in one go: who, what they said, what they promised and by when. */
export function CallForm({ c, today, onClose, onSaved }: FormProps) {
  const [v, setV] = useState({ date: today, who: "", text: "", promise: "", due: "" });
  const { busy, error, run } = useSubmit();
  const set = (k: keyof typeof v) => (e: { target: { value: string } }) => setV((x) => ({ ...x, [k]: e.target.value }));
  return (
    <Modal title="Rozmowa telefoniczna" onClose={onClose}>
      <div className="row">
        <label className="field">
          <span>Kiedy</span>
          <input type="date" value={v.date} max={today} onChange={set("date")} />
        </label>
        <label className="field">
          <span>Z kim</span>
          <input type="text" autoFocus value={v.who} placeholder="np. administracja, imię i stanowisko" onChange={set("who")} />
        </label>
      </div>
      <label className="field">
        <span>Co ustalono</span>
        <textarea rows={3} value={v.text} onChange={set("text")} />
      </label>
      <div className="row">
        <label className="field" style={{ flex: "2 1 240px" }}>
          <span>Co obiecano</span>
          <input type="text" value={v.promise} placeholder="np. hydraulik sprawdzi pion" onChange={set("promise")} />
        </label>
        <label className="field">
          <span>Do kiedy</span>
          <input type="date" value={v.due} min={v.date} onChange={set("due")} />
        </label>
      </div>
      <p className="muted" style={{ margin: 0 }}>
        Obietnica z datą trafi do terminów spółdzielni i Cerber jej przypilnuje. Rozmowę trudno potem udowodnić, więc ważne ustalenia potwierdź pismem lub e-mailem.
      </p>
      {error && <div className="error" role="alert">{error}</div>}
      <div className="actions">
        <CancelButton />
        <button
          className="btn primary"
          disabled={busy || !v.date || !(v.text.trim() || v.promise.trim()) || (!!v.due && !v.promise.trim())}
          onClick={() =>
            run(async () => {
              await action("noteCall", { caseId: c.id, call: { ...v, due: v.due || undefined } });
              onSaved();
            })
          }
        >
          Zapisz rozmowę
        </button>
      </div>
    </Modal>
  );
}

/** One more observation; what was noticed last time is already filled in. */
export function ObservationForm({ c, today, onClose, onSaved }: FormProps) {
  const last = observationsOf(c).at(-1);
  const [v, setV] = useState({ date: today, time: "", what: last?.what ?? "", value: "", note: "" });
  const { busy, error, run } = useSubmit();
  const set = (k: keyof typeof v) => (e: { target: { value: string } }) => setV((x) => ({ ...x, [k]: e.target.value }));
  const known = [...new Set([...(c.observations ?? []).map((x) => x.what), "Temperatura w mieszkaniu", "Temperatura wody w kranie", "Hałas", "Winda nie działa"])];
  return (
    <Modal title="Obserwacja" onClose={onClose}>
      <div className="row">
        <label className="field">
          <span>Dzień</span>
          <input type="date" value={v.date} max={today} onChange={set("date")} />
        </label>
        <label className="field">
          <span>Godzina (niewymagane)</span>
          <input type="time" value={v.time} onChange={set("time")} />
        </label>
      </div>
      <div className="row">
        <label className="field" style={{ flex: "2 1 240px" }}>
          <span>Co</span>
          <input type="text" list="observation-kinds" value={v.what} onChange={set("what")} />
          <datalist id="observation-kinds">
            {known.map((x) => (
              <option key={x} value={x} />
            ))}
          </datalist>
        </label>
        <label className="field">
          <span>Wartość lub czas trwania</span>
          <input type="text" autoFocus={!!last} value={v.value} placeholder="np. 15,5 °C" onChange={set("value")} />
        </label>
      </div>
      <label className="field">
        <span>Uwagi (np. czym mierzono, kto widział; trafią do wydruku sprawy)</span>
        <input type="text" value={v.note} onChange={set("note")} />
      </label>
      {error && <div className="error" role="alert">{error}</div>}
      <div className="actions">
        <CancelButton />
        <button
          className="btn primary"
          disabled={busy || !v.date || !v.what.trim()}
          onClick={() =>
            run(async () => {
              await action("addObservation", { caseId: c.id, observation: v });
              onSaved();
            })
          }
        >
          Zapisz
        </button>
      </div>
    </Modal>
  );
}

export function CostForm({ c, today, onClose, onSaved }: FormProps) {
  const [v, setV] = useState({ date: today, label: "", amount: "" });
  const [kind, setKind] = useState<CostKind>("cost");
  const [file, setFile] = useState<File | null>(null);
  const { busy, error, run } = useSubmit();
  const amount = parseMoney(v.amount);
  return (
    <Modal title="Koszt lub szkoda" onClose={onClose}>
      <div className="row">
        <label className="field">
          <span>Rodzaj</span>
          <select value={kind} onChange={(e) => setKind(e.target.value as CostKind)}>
            {(Object.keys(COST_LABEL) as CostKind[]).map((k) => (
              <option key={k} value={k}>
                {COST_LABEL[k]}
              </option>
            ))}
          </select>
        </label>
        <label className="field">
          <span>Dzień</span>
          <input type="date" value={v.date} max={today} onChange={(e) => setV({ ...v, date: e.target.value })} />
        </label>
        <label className="field">
          <span>Kwota w zł</span>
          <input type="text" inputMode="decimal" value={v.amount} placeholder="np. 249,90" onChange={(e) => setV({ ...v, amount: e.target.value })} />
        </label>
      </div>
      <label className="field">
        <span>Za co</span>
        <input type="text" autoFocus value={v.label} placeholder="np. malowanie sufitu po zalaniu" onChange={(e) => setV({ ...v, label: e.target.value })} />
      </label>
      <label className="field">
        <span>Rachunek, faktura lub wycena (niewymagane)</span>
        <input type="file" accept=".pdf,image/*,.doc,.docx,.odt" onChange={(e) => setFile(e.target.files?.[0] ?? null)} />
      </label>
      {v.amount.trim() && amount === undefined && <div className="error" role="alert">Podaj kwotę, np. 249,90.</div>}
      {error && <div className="error" role="alert">{error}</div>}
      <div className="actions">
        <CancelButton />
        <button
          className="btn primary"
          disabled={busy || !v.date || !v.label.trim() || !amount}
          onClick={() =>
            run(async () => {
              await upload("addCost", { caseId: c.id, cost: { date: v.date, label: v.label, kind, amount } }, file ? [file] : []);
              onSaved();
            })
          }
        >
          Zapisz
        </button>
      </div>
    </Modal>
  );
}

type SuitFrom = "meeting" | "learned" | "notice";
const FROM: Record<SuitFrom, string> = {
  meeting: "od dnia zebrania",
  learned: "od dnia, w którym dowiedziałem się o uchwale (nie było mnie, bo zebranie zwołano wadliwie)",
  notice: "od zawiadomienia o uchwale (gdy wymaga go ustawa lub statut)",
};

/** The six weeks to sue over a resolution of the General Meeting, from a date only the user knows. */
export function SuitForm({ c, today, onClose, onSaved }: FormProps) {
  const [meeting, setMeeting] = useState("");
  const [from, setFrom] = useState<SuitFrom>("meeting");
  const [date, setDate] = useState("");
  const { busy, error, run } = useSubmit();
  return (
    <Modal title="Termin na zaskarżenie uchwały" onClose={onClose}>
      <p className="muted" style={{ marginTop: 0 }}>
        Powództwo o uchylenie uchwały Walnego Zgromadzenia wnosi się w ciągu sześciu tygodni ({SUIT_SOURCE}). Pismo do spółdzielni tego terminu nie zatrzymuje.
      </p>
      <label className="field">
        <span>Dzień Walnego Zgromadzenia (gdy odbywało się w częściach, wpisz pierwszą z nich: tak bezpieczniej)</span>
        <input type="date" autoFocus value={meeting} max={today} onChange={(e) => setMeeting(e.target.value)} />
      </label>
      <fieldset>
        <legend>Sześć tygodni licz</legend>
        {(Object.keys(FROM) as SuitFrom[]).map((k) => (
          <label key={k} className="radio">
            <input type="radio" name="suit-from" checked={from === k} onChange={() => setFrom(k)} />
            <span>{FROM[k]}</span>
          </label>
        ))}
        {from !== "meeting" && <input type="date" aria-label="Od którego dnia" value={date} min={meeting} max={today} onChange={(e) => setDate(e.target.value)} />}
      </fieldset>
      <p className="muted" style={{ margin: 0 }}>
        Cerber nie przesuwa tego terminu z weekendu na poniedziałek, żeby zostawić zapas, i nie układa pozwu. Skonsultuj go z prawnikiem. Uchwał Zarządu i Rady Nadzorczej ten przepis nie dotyczy.
      </p>
      {error && <div className="error" role="alert">{error}</div>}
      <div className="actions">
        <CancelButton />
        <button
          className="btn primary"
          disabled={busy || !meeting || (from !== "meeting" && !date)}
          onClick={() =>
            run(async () => {
              await action<Deadline>("addSuitDeadline", { caseId: c.id, suit: { meeting, from, date: date || undefined } });
              onSaved();
            })
          }
        >
          Dodaj termin
        </button>
      </div>
    </Modal>
  );
}

export type RecordDialog = "call" | "observation" | "cost" | "suit";

/** The dialogs above, by name. */
export function RecordForm({ kind, ...props }: FormProps & { kind: RecordDialog }) {
  const Form = { call: CallForm, observation: ObservationForm, cost: CostForm, suit: SuitForm }[kind];
  return <Form {...props} />;
}

const SHOWN = 5;

/** Observations and money of the case, beside its timeline. */
export function RecordsPanel({ c, onAdd, onClaim, act }: { c: Case; onAdd: (kind: RecordDialog) => void; onClaim: () => void; act: (op: string, args: object) => Promise<unknown> }) {
  const [all, setAll] = useState(false);
  const seen = observationsOf(c).reverse();
  const costs = costsOf(c).reverse();
  const suit = c.topic === "resolution" && c.stage !== "closed" && !c.deadlines.some((d) => d.source === SUIT_SOURCE);
  return (
    <>
      {suit && (
        <div className="panel">
          <h2 className="label" style={{ margin: 0 }}>
            Zaskarżenie uchwały
          </h2>
          <p className="muted" style={{ margin: "6px 0 10px", fontSize: 13 }}>
            Na pozew do sądu jest sześć tygodni. Podaj dzień zebrania, a Cerber przypilnuje terminu.
          </p>
          <button className="btn small" onClick={() => onAdd("suit")}>
            Ustaw termin na pozew
          </button>
        </div>
      )}
      <Fold title="Obserwacje i koszty" note={[seen.length && `wpisy: ${seen.length}`, costs.length && money(claimTotal(c))].filter(Boolean).join(", ") || "brak"} className="records">
        <div className="records-head">
          <h3>Obserwacje</h3>
          <button className="btn link" onClick={() => onAdd("observation")}>
            + Dodaj
          </button>
        </div>
        {seen.length ? (
          <ul>
            {(all ? seen : seen.slice(0, SHOWN)).map((x) => (
              <li key={x.id}>
                <span>
                  {x.what}
                  {x.value && <strong> {x.value}</strong>}
                  <span className="muted">
                    {" "}
                    · {formatDate(x.date)} {x.time}
                    {x.note ? ` · ${x.note}` : ""}
                  </span>
                </span>
                <button className="file-x" aria-label={`Usuń obserwację ${x.what} z ${formatDate(x.date)}`} onClick={() => void act("deleteObservation", { id: x.id })}>
                  ✕
                </button>
              </li>
            ))}
          </ul>
        ) : (
          <p className="muted">Notuj to, co się powtarza: temperaturę, hałas, awarie windy. Tabela trafi do wydruku sprawy i do skargi.</p>
        )}
        {seen.length > SHOWN && (
          <button className="btn link" onClick={() => setAll(!all)}>
            {all ? "Pokaż ostatnie" : `Pokaż wszystkie (${seen.length})`}
          </button>
        )}
        <div className="records-head">
          <h3>Koszty i szkody</h3>
          <button className="btn link" onClick={() => onAdd("cost")}>
            + Dodaj
          </button>
        </div>
        {costs.length ? (
          <>
            <ul>
              {costs.map((x) => (
                <li key={x.id}>
                  <span>
                    {x.label} <strong>{x.kind === "paid" ? `-${money(x.amount)}` : money(x.amount)}</strong>
                    <span className="muted">
                      {" "}
                      · {COST_LABEL[x.kind]} · {formatDate(x.date)}
                    </span>
                    {x.file && (
                      <a href={fileUrl(x.file.id)} target="_blank" rel="noreferrer">
                        {" "}
                        <I.Clip size={12} /> {x.file.name}
                      </a>
                    )}
                  </span>
                  <button className="file-x" aria-label={`Usuń kwotę ${x.label}`} onClick={() => void act("deleteCost", { id: x.id })}>
                    ✕
                  </button>
                </li>
              ))}
            </ul>
            <div className="records-head">
              <span>
                Do zwrotu: <strong>{money(claimTotal(c))}</strong>
              </span>
              {c.stage !== "closed" && claimTotal(c) > 0 && (
                <button className="btn small" onClick={onClaim}>
                  Wezwanie do zapłaty
                </button>
              )}
            </div>
          </>
        ) : (
          <p className="muted">Wydatki, szkody i zwroty z rachunkami. Cerber policzy sumę do roszczenia.</p>
        )}
      </Fold>
    </>
  );
}
