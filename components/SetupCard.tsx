"use client";
import { useState } from "react";
import { LAWS } from "@/lib/laws";
import type { Tab } from "@/lib/route";
import { setupItems, type SetupKey } from "@/lib/setup";
import { downloadLaw } from "./api";
import type { AppState } from "./App";
import { useSubmit } from "./forms";

const HIDDEN = "cerber-setup-hidden";
const TARGET: Record<Exclude<SetupKey, "laws">, { tab: Tab; id: string }> = {
  coop: { tab: "settings", id: "setup-coop" },
  email: { tab: "settings", id: "setup-coop" },
  people: { tab: "settings", id: "setup-people" },
  rules: { tab: "rules", id: "setup-docs" },
  deadlines: { tab: "rules", id: "setup-deadlines" },
  organs: { tab: "rules", id: "setup-organs" },
};

/** "Konfiguracja": what every letter lacks until it is filled in once. Hiding it lasts until the list changes. */
export function SetupCard({ app, open: opened, onStart }: { app: AppState; open: boolean; onStart: () => void }) {
  const items = setupItems(app.db);
  const now = items.map((x) => x.key).join(",");
  const [hidden, setHidden] = useState(() => localStorage.getItem(HIDDEN));
  /** With cases already there it is one line, so that it does not push them off the screen. */
  const [open, setOpen] = useState(opened);
  const { busy, error, run } = useSubmit();
  if (!items.length || hidden === now) return null;
  const getLaws = () =>
    run(async () => {
      try {
        for (const l of LAWS) if (!app.db.rules.some((r) => r.law?.act === l.act)) await downloadLaw(l.key);
      } finally {
        await app.reload();
      }
    });
  return (
    <section className="panel setup" aria-label="Dokończ konfigurację">
      <div className="setup-head">
        <h2 className="label">Konfiguracja</h2>
        <span className="muted">
          brakuje {items.length} rzeczy do pełnych pism
        </span>
        <button className="btn small" style={{ marginLeft: "auto" }} onClick={onStart}>
          Krok po kroku
        </button>
        <button className="btn link" aria-expanded={open} onClick={() => setOpen(!open)}>
          {open ? "Zwiń listę" : "Rozwiń listę"}
        </button>
        <button
          className="btn link"
          onClick={() => {
            localStorage.setItem(HIDDEN, now);
            setHidden(now);
          }}
        >
          Ukryj
        </button>
      </div>
      {open && (
        <ul>
          {items.map((x) => (
            <li key={x.key}>
              <span>
                <strong>{x.label}</strong> <span className="muted">{x.why}</span>
              </span>
              {x.key === "laws" ? (
                <button className="btn small" disabled={busy} onClick={getLaws}>
                  {busy ? "Pobieranie…" : "Pobierz"}
                </button>
              ) : (
                <button className="btn small" onClick={() => app.openTab(TARGET[x.key as keyof typeof TARGET].tab, TARGET[x.key as keyof typeof TARGET].id)}>
                  Uzupełnij
                </button>
              )}
            </li>
          ))}
        </ul>
      )}
      {error && <div className="error" role="alert">{error}</div>}
    </section>
  );
}
