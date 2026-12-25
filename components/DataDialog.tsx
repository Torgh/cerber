"use client";
import { useEffect, useState } from "react";
import { formatDate, plural } from "@/lib/dates";
import type { TrashItem } from "@/lib/types";
import { action, loadCopies, restoreBackup, restoreCopy, type Restored } from "./api";
import type { AppState } from "./App";
import { Modal, useSubmit } from "./forms";
import { ReminderForm } from "./ReminderForm";

const TRASH_DAYS = 30;
const daysLeft = (x: TrashItem, now: number) => Math.max(0, Math.ceil(TRASH_DAYS - (now - Date.parse(x.at)) / 86_400_000));

/** "Kopia i kosz": the backup with the scans, going back to one, and what was deleted lately. */
export function DataDialog({ app, onClose }: { app: AppState; onClose: () => void }) {
  const [copies, setCopies] = useState<{ name: string; at: string }[]>([]);
  const [copy, setCopy] = useState("");
  const [done, setDone] = useState("");
  const [now] = useState(() => Date.now());
  const { busy, error, run } = useSubmit();
  const { updatedAt } = app.db;
  useEffect(() => {
    let gone = false;
    loadCopies()
      .then((x) => !gone && setCopies(x))
      .catch(() => {});
    return () => {
      gone = true;
    };
  }, [updatedAt]);
  const trash = [...app.db.trash].reverse();

  const restore = (what: string, fn: () => Promise<Restored>) => {
    if (!confirm(`Przywrócić ${what}? Zastąpi wszystkie obecne dane (spraw: ${app.db.cases.length}). Obecny stan zostanie zapisany w kopiach, więc będzie można do niego wrócić.`)) return;
    void run(async () => {
      setDone("");
      const r = await fn();
      await app.reload();
      setDone(`Przywrócono. Spraw: ${r.cases}.${r.missing ? ` Brakuje plików: ${r.missing}. Były usunięte wcześniej albo nie ma ich w tej kopii.` : ""}`);
    });
  };

  return (
    <Modal title="Kopia i kosz" onClose={onClose}>
      <section className="data-part">
        <h3>Kopia zapasowa</h3>
        <p className="muted">Jeden plik .zip ze wszystkimi sprawami, regulaminami i skanami. Trzymaj go poza tym komputerem. Zawiera dane osobowe i nie jest zaszyfrowany.</p>
        <div className="inbox-drop">
          <a className="btn small primary" href="/api/backup">
            Pobierz kopię
          </a>
          <label className="btn small file-pick">
            Przywróć z pliku
            <input
              type="file"
              accept=".zip"
              disabled={busy}
              onChange={(e) => {
                const file = e.target.files?.[0];
                e.target.value = "";
                if (file) restore(`kopię „${file.name}”`, () => restoreBackup(file));
              }}
            />
          </label>
        </div>
        {copies.length > 0 && (
          <>
            <p className="muted">Cerber sam zapisuje też kopię danych, bez skanów, z każdego dnia, w którym coś się zmieniło.</p>
            <div className="inbox-drop">
              <select aria-label="Kopia dzienna" value={copy} onChange={(e) => setCopy(e.target.value)}>
                <option value="">wybierz kopię</option>
                {copies.map((c) => (
                  <option key={c.name} value={c.name}>
                    {c.name.startsWith("przed") ? "sprzed przywrócenia, " : ""}
                    {formatDate(c.at.slice(0, 10))} {new Date(c.at).toLocaleTimeString("pl-PL", { hour: "2-digit", minute: "2-digit" })}
                  </option>
                ))}
              </select>
              <button className="btn small" disabled={busy || !copy} onClick={() => restore("wybraną kopię", () => restoreCopy(copy))}>
                Przywróć
              </button>
            </div>
          </>
        )}
        {done && <p role="status">{done}</p>}
      </section>
      <section className="data-part">
        <h3>Kosz{trash.length ? ` · ${trash.length}` : ""}</h3>
        {trash.length ? (
          <>
            <ul className="trash">
              {trash.map((x) => (
                <li key={x.id}>
                  <span>
                    {x.label}
                    <span className="muted">
                      {x.caseId ? ` · #${x.caseId}` : ""} · zniknie za {daysLeft(x, now)} {plural(daysLeft(x, now), "dzień", "dni", "dni")}
                    </span>
                  </span>
                  <button
                    className="btn small"
                    disabled={busy}
                    onClick={() =>
                      run(async () => {
                        await action("restoreTrash", { id: x.id });
                        await app.reload();
                      })
                    }
                  >
                    Przywróć
                  </button>
                </li>
              ))}
            </ul>
            <button
              className="btn small danger"
              style={{ justifySelf: "start" }}
              disabled={busy}
              onClick={() =>
                confirm(`Usunąć na zawsze to, co jest w koszu (${trash.length}), razem z plikami? Tego nie da się cofnąć.`) &&
                run(async () => {
                  await action("emptyTrash", {});
                  await app.reload();
                })
              }
            >
              Opróżnij kosz
            </button>
          </>
        ) : (
          <p className="muted">Pusto. Usunięte sprawy, zdarzenia, projekty i pliki czekają tu {TRASH_DAYS} dni.</p>
        )}
      </section>
      <ReminderForm />
      {error && <div className="error">{error}</div>}
      <div className="actions">
        <button className="btn" onClick={onClose}>
          Zamknij
        </button>
      </div>
    </Modal>
  );
}
