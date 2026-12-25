"use client";
import { useState } from "react";
import { personText } from "@/lib/format";
import type { Person } from "@/lib/types";
import type { AppState } from "./App";
import { DataSections } from "./DataSections";
import { PersonForm } from "./forms";
import { Flask } from "./icons";
import { ReminderForm } from "./ReminderForm";
import { CoopCard } from "./RuleSettings";
import type { Theme } from "./useTheme";

const THEMES: Record<Theme, string> = { system: "jak w systemie", light: "jasny", dark: "ciemny" };

function People({ app }: { app: AppState }) {
  const [person, setPerson] = useState<Person | "new" | null>(null);
  const { people } = app.db;
  return (
    <section id="setup-people" className="card settings">
      <div className="setup-head">
        <h2>Osoby</h2>
        <button className="btn small" onClick={() => setPerson("new")}>
          + Osoba
        </button>
      </div>
      <p className="muted">Kto pisze do spółdzielni. Niektóre wnioski, np. o kopie dokumentów, może złożyć tylko członek.</p>
      {people.map((p) => (
        <button key={p.id} className="card person" onClick={() => setPerson(p)}>
          <strong>{personText(app.db, p)}</strong>
          {p.note && <div className="muted">{p.note}</div>}
        </button>
      ))}
      {people
        .filter((p) => p.role === "proxy")
        .map((p) => (
          <p key={p.id} className="muted">
            <a href={`/api/papers?proxy=${p.id}${p.proxyFor ? `&member=${p.proxyFor}` : ""}`} target="_blank" rel="noreferrer">
              Wzór pełnomocnictwa: {p.name}
            </a>{" "}
            (do druku i własnoręcznego podpisu)
          </p>
        ))}
      {person && (
        <PersonForm
          person={person === "new" ? undefined : person}
          people={people}
          onClose={() => setPerson(null)}
          onSaved={async () => {
            setPerson(null);
            await app.reload();
          }}
        />
      )}
    </section>
  );
}

/** Everything set once: who writes and to whom, reminders, the look, and the data itself. */
export default function SettingsView({ app, theme, onTheme, demo }: { app: AppState; theme: Theme; onTheme: (t: Theme) => void; demo: { has: boolean; busy: boolean; run: (load: boolean) => void } }) {
  return (
    <section className="rules">
      <div className="detail-inner">
        <h1 className="page-title">Ustawienia</h1>
        <People app={app} />
        <CoopCard app={app} />
        <section className="card settings">
          <h2>Przypomnienia</h2>
          <ReminderForm />
          <div>
            <a className="btn small" href="/api/calendar">
              Terminy do kalendarza
            </a>{" "}
            <span className="muted">Plik .ics z alarmami, do telefonu lub Outlooka.</span>
          </div>
        </section>
        <section className="card settings">
          <h2>Wygląd</h2>
          <fieldset>
            <legend>Motyw</legend>
            <div className="toolbar">
              {(Object.keys(THEMES) as Theme[]).map((t) => (
                <label key={t} className="radio">
                  <input type="radio" name="theme" checked={theme === t} onChange={() => onTheme(t)} />
                  {THEMES[t]}
                </label>
              ))}
            </div>
          </fieldset>
        </section>
        <DataSections app={app} />
        <section className="card settings">
          <h2>Dane demo</h2>
          <p className="muted">{demo.has ? "Przykładowe sprawy są wczytane. Usunięcie nie rusza Twoich." : "Przykładowe sprawy, regulamin i skan do oceny, żeby zobaczyć, jak działa Cerber."}</p>
          <div>
            <button className="btn small" disabled={demo.busy} onClick={() => demo.run(!demo.has)}>
              <Flask size={16} /> {demo.busy ? "Chwila…" : demo.has ? "Usuń demo" : "Wczytaj demo"}
            </button>
          </div>
        </section>
        <p className="muted data-path">Dane są tylko na tym komputerze: {app.dataDir}</p>
      </div>
    </section>
  );
}
