"use client";
import { useEffect, useState } from "react";
import { loadReminder, saveReminder, type ReminderState } from "./api";
import { useSubmit } from "./forms";

/** Turns the daily Windows notification on and off. Shows nothing where the system has none. */
export function ReminderForm() {
  const [state, setState] = useState<ReminderState | null>(null);
  const [time, setTime] = useState("09:00");
  const { busy, error, run } = useSubmit();
  useEffect(() => {
    let gone = false;
    loadReminder()
      .then((s) => {
        if (gone) return;
        setState(s);
        if (s.time) setTime(s.time);
      })
      .catch(() => {});
    return () => {
      gone = true;
    };
  }, []);
  if (!state?.supported) return null;
  const set = (t: string | null) => run(async () => setState(await saveReminder(t)));
  return (
    <div className="reminder">
      <strong>Codzienne przypomnienie</strong>
      <span className="muted">
        {state.enabled ? `Włączone, codziennie o ${state.time}.` : "Powiadomienie Windows, gdy coś wymaga działania, także gdy Cerber jest zamknięty. Doda zadanie do Harmonogramu zadań."}
      </span>
      <span className="inbox-drop">
        <input type="time" style={{ width: 120 }} aria-label="Godzina przypomnienia" value={time} onChange={(e) => setTime(e.target.value)} />
        {(!state.enabled || time !== state.time) && (
          <button type="button" className="btn small" disabled={busy || !time} onClick={() => set(time)}>
            {state.enabled ? "Zmień godzinę" : "Włącz"}
          </button>
        )}
        {state.enabled && (
          <button type="button" className="btn small" disabled={busy} onClick={() => set(null)}>
            Wyłącz
          </button>
        )}
      </span>
      {error && <div className="error" role="alert">{error}</div>}
    </div>
  );
}
