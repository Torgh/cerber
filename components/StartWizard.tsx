"use client";
import { useState } from "react";
import { LAWS } from "@/lib/laws";
import { scopedDb } from "@/lib/scope";
import { setupItems } from "@/lib/setup";
import { ROLE_LABEL, type Coop, type PersonRole } from "@/lib/types";
import { action, downloadLaw, upload } from "./api";
import type { AppState } from "./App";
import { CancelButton, Modal, useSubmit } from "./forms";
import { ReminderForm } from "./ReminderForm";

const STEPS = ["Spółdzielnia", "Nadawca", "Statut", "Ustawy i przypomnienia"] as const;

const FIELDS: [keyof Omit<Coop, "demo">, string, string][] = [
  ["name", "Nazwa spółdzielni", "np. Spółdzielnia Mieszkaniowa „Przykład”"],
  ["address", "Adres", "ulica, kod i miejscowość"],
  ["city", "Miejscowość w nagłówku pisma", "np. Warszawa"],
  ["email", "E-mail spółdzielni", ""],
  ["adminName", "Administracja osiedla (jeśli jest osobna)", "np. Administracja Osiedla Południe"],
  ["adminEmail", "E-mail administracji", ""],
];

/** The first start: what every letter needs, one thing at a time. Each step saves by itself and any can be skipped. */
export function StartWizard({ app, onClose, onNewCase }: { app: AppState; onClose: () => void; onNewCase: () => void }) {
  const [step, setStep] = useState(0);
  const own = scopedDb(app.db);
  const [coop, setCoop] = useState<Partial<Omit<Coop, "demo">>>(own.coop ?? {});
  const [me] = useState(() => own.people.find((p) => p.role !== "other"));
  const [person, setPerson] = useState({ name: me?.name ?? "", address: me?.address ?? "", role: (me?.role ?? "member") as PersonRole });
  const [file, setFile] = useState<File | null>(null);
  const [title, setTitle] = useState("Statut Spółdzielni");
  const { busy, error, run } = useSubmit();
  const hasStatute = own.rules.some((r) => r.kind === "statute" && !r.supersededBy);
  const missingLaws = LAWS.filter((l) => !app.db.rules.some((r) => r.law?.act === l.act));
  const next = () => setStep((s) => s + 1);
  const save = () =>
    run(async () => {
      if (step === 0) await action("saveCoop", { name: "", ...coop });
      if (step === 1) await action("savePerson", { id: me?.id, ...person });
      if (step === 2 && file) await upload("addRules", { title, kind: "statute" }, [file]);
      await app.reload();
      setFile(null);
      next();
    });
  const getLaws = () =>
    run(async () => {
      try {
        for (const l of missingLaws) await downloadLaw(l.key);
      } finally {
        await app.reload();
      }
    });
  const ready = step === 0 ? !!coop.name?.trim() : step === 1 ? !!person.name.trim() : !!file && !!title.trim();
  const later = setupItems(app.db).filter((x) => x.key === "deadlines" || x.key === "organs");

  return (
    <Modal title="Zacznij z Cerberem" onClose={onClose}>
      <ol className="steps" aria-label="Kroki">
        {STEPS.map((s, i) => (
          <li key={s} aria-current={i === step ? "step" : undefined} className={i < step ? "done" : undefined}>
            {s}
          </li>
        ))}
      </ol>
      {step === 0 && (
        <>
          <p className="muted">Te dane trafią do nagłówka każdego pisma. Wystarczy nazwa, resztę możesz dopisać później w Ustawieniach.</p>
          <div className="row">
            {FIELDS.map(([k, label, hint]) => (
              <label key={k} className="field" style={{ flex: "1 1 260px" }}>
                <span>{label}</span>
                <input type={k.toLowerCase().includes("email") ? "email" : "text"} value={coop[k] ?? ""} placeholder={hint} onChange={(e) => setCoop((x) => ({ ...x, [k]: e.target.value }))} />
              </label>
            ))}
          </div>
        </>
      )}
      {step === 1 && (
        <>
          <p className="muted">Kto podpisuje pisma. Niektóre wnioski może złożyć tylko członek spółdzielni, dlatego rola ma znaczenie.</p>
          <div className="row">
            <label className="field">
              <span>Imię i nazwisko</span>
              <input type="text" value={person.name} onChange={(e) => setPerson({ ...person, name: e.target.value })} />
            </label>
            <label className="field">
              <span>Rola</span>
              <select value={person.role} onChange={(e) => setPerson({ ...person, role: e.target.value as PersonRole })}>
                {(Object.keys(ROLE_LABEL) as PersonRole[]).map((r) => (
                  <option key={r} value={r}>
                    {ROLE_LABEL[r]}
                  </option>
                ))}
              </select>
            </label>
          </div>
          <label className="field">
            <span>Adres i kontakt</span>
            <input type="text" value={person.address} placeholder="ulica, numer lokalu, kod i miejscowość, telefon lub e-mail" onChange={(e) => setPerson({ ...person, address: e.target.value })} />
          </label>
        </>
      )}
      {step === 2 && (
        <>
          <p className="muted">
            Ze statutu wynikają terminy odpowiedzi i odwołań. {hasStatute ? "Statut jest już wczytany, możesz iść dalej." : "Wczytaj PDF z tekstem lub plik TXT. Zeskanowany statut odczyta Claude: poproś go o wczytanie pliku do Cerbera."}
          </p>
          <div className="row">
            <label className="field">
              <span>Tytuł</span>
              <input type="text" value={title} onChange={(e) => setTitle(e.target.value)} />
            </label>
            <label className="field">
              <span>Plik (PDF, TXT)</span>
              <input type="file" accept=".pdf,.txt,.md" onChange={(e) => setFile(e.target.files?.[0] ?? null)} />
            </label>
          </div>
        </>
      )}
      {step === 3 && (
        <>
          <p className="muted">Przepis trafia do pisma tylko wtedy, gdy jest w bazie. Do Sejmu wysyłany jest tylko numer aktu.</p>
          {missingLaws.length ? (
            <button className="btn" style={{ justifySelf: "start" }} disabled={busy} onClick={getLaws}>
              {busy ? "Pobieranie…" : `Pobierz ustawy (${missingLaws.length})`}
            </button>
          ) : (
            <p>Ustawy są pobrane.</p>
          )}
          <ReminderForm />
          {later.length > 0 && (
            <p className="muted">
              Zostało jeszcze: {later.map((x) => x.label.toLowerCase()).join(" i ")}. Wpiszesz je w Regulaminach na podstawie statutu. Cerber nie zakłada żadnej liczby dni sam.
            </p>
          )}
        </>
      )}
      {error && <div className="error" role="alert">{error}</div>}
      <div className="actions">
        {step === 0 ? (
          <CancelButton />
        ) : (
          <button className="btn" disabled={busy} onClick={() => setStep(step - 1)}>
            Wstecz
          </button>
        )}
        {step < 3 ? (
          <>
            <button className="btn" disabled={busy} onClick={next}>
              Pomiń
            </button>
            <button className="btn primary" disabled={busy || !ready} onClick={save}>
              {busy ? "Zapisywanie…" : "Zapisz i dalej"}
            </button>
          </>
        ) : (
          <>
            <button className="btn" disabled={busy} onClick={onClose}>
              Gotowe
            </button>
            <button className="btn primary" disabled={busy} onClick={onNewCase}>
              Pierwsza sprawa
            </button>
          </>
        )}
      </div>
    </Modal>
  );
}
