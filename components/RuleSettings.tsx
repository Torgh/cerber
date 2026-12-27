"use client";
import { useState } from "react";
import { formatDate, plCount } from "@/lib/dates";
import { LAWS } from "@/lib/laws";
import { TEMPLATE_FIELDS } from "@/lib/template";
import { ADDRESSEE_LABEL, CATEGORIES, CATEGORY_LABEL, type Category, type Coop, type Count, type Organ } from "@/lib/types";
import { action, downloadLaw } from "./api";
import type { AppState } from "./App";
import { useSubmit } from "./forms";

/** Acts from the Sejm's API: which are stored, from which text, and whether it has been amended since. */
export function LawsCard({ app }: { app: AppState }) {
  const [current, setCurrent] = useState<string | null>(null);
  const [notes, setNotes] = useState<Record<string, string>>({});
  const { busy, error, run } = useSubmit();
  const docs = app.db.rules.filter((r) => r.law && !r.supersededBy);
  const get = (keys: string[]) =>
    run(async () => {
      try {
        for (const k of keys) {
          setCurrent(k);
          const r = await downloadLaw(k);
          setNotes((n) => ({ ...n, [k]: r.missing.length ? `nie znaleziono: ${r.missing.join(", ")}` : r.updated ? "wczytano nowszy tekst" : "aktualny" }));
          await app.reload();
        }
      } finally {
        setCurrent(null);
      }
    });
  const lacking = LAWS.filter((l) => !docs.some((d) => d.law!.act === l.act));
  return (
    <div className="card">
      <h2>Ustawy</h2>
      <p className="muted" style={{ marginTop: 4 }}>
        Teksty jednolite z Dziennika Ustaw, pobierane z API Sejmu. Do API trafia tylko numer aktu. Pisma powołują przepis dopiero, gdy jest tutaj.
      </p>
      <div className="table-wrap">
        <table className="rules-table">
          <tbody>
            {LAWS.map((l) => {
              const law = docs.find((d) => d.law!.act === l.act)?.law;
              return (
                <tr key={l.key}>
                  <td>
                    {l.title}
                    {!!law?.amendedBy?.length && (
                      <div className="tone-soon">
                        Zmiany po tekście jednolitym: {law.amendedBy.length}, ostatnia od {formatDate(law.amendedBy.at(-1)!.date)}. Porównaj przepis z{" "}
                        <a href="https://isap.sejm.gov.pl/" target="_blank" rel="noreferrer">
                          ISAP
                        </a>
                        .
                      </div>
                    )}
                  </td>
                  <td className="muted">{law ? `${law.text}${law.partial ? ", wybrane artykuły" : ""} · sprawdzono ${formatDate(law.checkedAt)}` : "nie pobrano"}</td>
                  <td className="muted">{current === l.key ? "pobieranie…" : notes[l.key]}</td>
                  <td>
                    <button className="btn small" disabled={busy} onClick={() => get([l.key])}>
                      {law ? "Sprawdź" : "Pobierz"}
                    </button>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      {error && <div className="error" role="alert">{error}</div>}
      {lacking.length > 1 && (
        <button className="btn primary" disabled={busy} onClick={() => get(lacking.map((l) => l.key))}>
          {busy ? "Pobieranie…" : "Pobierz wszystkie"}
        </button>
      )}
    </div>
  );
}

type Part = "reply" | "appeal";

function CountEditor({ value, onSave, onClose }: { value?: Count & { source: string }; onSave: (v: { months: number; days: number; source: string } | null) => Promise<void>; onClose: () => void }) {
  const [months, setMonths] = useState(value?.months ? String(value.months) : "");
  const [days, setDays] = useState(value?.days ? String(value.days) : "");
  const [source, setSource] = useState(value?.source ?? "");
  const { busy, error, run } = useSubmit();
  return (
    <div className="count-editor">
      <input type="number" min={0} aria-label="Miesiące" value={months} onChange={(e) => setMonths(e.target.value)} /> mies. +{" "}
      <input type="number" min={0} aria-label="Dni" value={days} onChange={(e) => setDays(e.target.value)} /> dni{" "}
      <input type="text" aria-label="Podstawa" placeholder="Statut § 12 ust. 3" value={source} onChange={(e) => setSource(e.target.value)} />
      <button className="btn small primary" disabled={busy || !(Number(months) || Number(days)) || !source.trim()} onClick={() => run(() => onSave({ months: Number(months) || 0, days: Number(days) || 0, source }))}>
        Zapisz
      </button>
      {value && (
        <button className="btn small" disabled={busy} onClick={() => run(() => onSave(null))}>
          Usuń
        </button>
      )}
      <button className="btn small" aria-label="Anuluj" onClick={onClose}>
        ✕
      </button>
      {error && <div className="error" role="alert">{error}</div>}
    </div>
  );
}

/** Deadlines of the organs: their time to answer an appeal, my time to appeal from their decision. */
export function OrganRules({ app }: { app: AppState }) {
  const [editing, setEditing] = useState<`${Organ}-${Part}` | null>(null);
  const rows: { organ: Organ; part: Part; label: string }[] = [
    { organ: "council", part: "reply", label: `${ADDRESSEE_LABEL.council}: czas na rozpatrzenie odwołania lub skargi` },
    { organ: "assembly", part: "reply", label: `${ADDRESSEE_LABEL.assembly}: czas na rozpatrzenie odwołania` },
    { organ: "board", part: "appeal", label: "Mój czas na odwołanie od odmowy Zarządu" },
    { organ: "council", part: "appeal", label: "Mój czas na odwołanie od odmowy Rady Nadzorczej" },
  ];
  return (
    <div className="card">
      <h2>Odwołania według statutu</h2>
      <p className="muted" style={{ marginTop: 4 }}>
        Termin z tabeli wyżej nie dotyczy odwołań. Po odmowie podpisanej przez organ Cerber sam doda Twój termin na odwołanie, jeśli wpiszesz go tutaj.
      </p>
      <div className="table-wrap">
        <table className="rules-table">
          <tbody>
            {rows.map(({ organ, part, label }) => {
              const key = `${organ}-${part}` as const;
              const v = app.db.organRules.find((r) => r.organ === organ)?.[part];
              return (
                <tr key={key}>
                  <td>{label}</td>
                  {editing === key ? (
                    <td colSpan={3}>
                      <CountEditor
                        value={v}
                        onClose={() => setEditing(null)}
                        onSave={async (x) => {
                          await action("setOrganRule", { organ, patch: { [part]: x } });
                          setEditing(null);
                          await app.reload();
                        }}
                      />
                    </td>
                  ) : (
                    <>
                      <td style={{ whiteSpace: "nowrap" }}>{v ? plCount(v) : <span className="muted">nie ustawiono</span>}</td>
                      <td className="muted">{v?.source}</td>
                      <td>
                        <button className="btn small" onClick={() => setEditing(key)}>
                          Zmień
                        </button>
                      </td>
                    </>
                  )}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function FilingRow({ app, category }: { app: AppState; category: Category }) {
  const r = app.db.filingRules.find((x) => x.category === category);
  const [editing, setEditing] = useState(false);
  const [memberOnly, setMemberOnly] = useState(false);
  const [form, setForm] = useState("");
  const [template, setTemplate] = useState("");
  const [source, setSource] = useState("");
  const { busy, error, run } = useSubmit();
  if (!editing)
    return (
      <tr>
        <td>{CATEGORY_LABEL[category]}</td>
        <td>{r ? [r.memberOnly && "tylko członek", r.form, r.template && "treść wzoru zapisana"].filter(Boolean).join(", ") : <span className="muted">bez wymogów</span>}</td>
        <td className="muted">{r?.source}</td>
        <td>
          <button
            className="btn small"
            onClick={() => {
              setMemberOnly(!!r?.memberOnly);
              setForm(r?.form ?? "");
              setTemplate(r?.template ?? "");
              setSource(r?.source ?? "");
              setEditing(true);
            }}
          >
            Zmień
          </button>
        </td>
      </tr>
    );
  return (
    <tr>
      <td>{CATEGORY_LABEL[category]}</td>
      <td colSpan={3}>
        <div className="count-editor">
          <label className="radio">
            <input type="checkbox" checked={memberOnly} onChange={(e) => setMemberOnly(e.target.checked)} /> tylko członek
          </label>
          <input type="text" aria-label="Forma" placeholder="forma, np. wzór z załącznika nr 1" value={form} onChange={(e) => setForm(e.target.value)} />
          <input type="text" aria-label="Podstawa" placeholder="podstawa, np. Regulamin § 4" value={source} onChange={(e) => setSource(e.target.value)} />
          <button
            className="btn small primary"
            disabled={busy || ((memberOnly || !!form.trim() || !!template.trim()) && !source.trim())}
            onClick={() =>
              run(async () => {
                await action("setFilingRule", { category, memberOnly, form, template, source });
                setEditing(false);
                await app.reload();
              })
            }
          >
            Zapisz
          </button>
          <button className="btn small" aria-label="Anuluj" onClick={() => setEditing(false)}>
            ✕
          </button>
          <label className="field template">
            <span>Treść wzoru (opcjonalnie). Przepisz ją z dokumentu, a w miejsca do wypełnienia wstaw: {Object.keys(TEMPLATE_FIELDS).map((x) => `{${x}}`).join(" ")}</span>
            <textarea rows={8} value={template} onChange={(e) => setTemplate(e.target.value)} />
          </label>
          {error && <div className="error" role="alert">{error}</div>}
        </div>
      </td>
    </tr>
  );
}

/** What a letter of each category must look like; checked before sending. */
export function FilingRules({ app }: { app: AppState }) {
  return (
    <details className="card">
      <summary>
        <strong>Wymogi formalne pism</strong> <span className="muted">kto może złożyć i na jakim wzorze</span>
      </summary>
      <div className="table-wrap">
        <table className="rules-table">
          <tbody>
            {CATEGORIES.map((c) => (
              <FilingRow key={c} app={app} category={c} />
            ))}
          </tbody>
        </table>
      </div>
    </details>
  );
}

const COOP_FIELDS: [Exclude<keyof Coop, "demo">, string][] = [
  ["name", "Nazwa spółdzielni"],
  ["address", "Adres spółdzielni"],
  ["adminName", "Administracja osiedla (nazwa)"],
  ["adminAddress", "Adres administracji"],
  ["email", "E-mail spółdzielni"],
  ["adminEmail", "E-mail administracji"],
  ["city", "Miejscowość przy dacie"],
];

/** The heading of generated letters. */
export function CoopCard({ app }: { app: AppState }) {
  const coop = app.db.coop;
  const [v, setV] = useState<Partial<Omit<Coop, "demo">>>(coop ? { ...coop, demo: undefined } as Omit<Coop, "demo"> : {});
  const [saved, setSaved] = useState(false);
  const { busy, error, run } = useSubmit();
  return (
    <section id="setup-coop" className="card settings">
      <h2>Spółdzielnia</h2>
      <p className="muted">Trafia do nagłówka każdego pisma, a e-maile służą do wysyłki.</p>
      <div className="row">
        {COOP_FIELDS.map(([k, label]) => (
          <label key={k} className="field" style={{ flex: "1 1 260px" }}>
            <span>{label}</span>
            <input
              type="text"
              value={v[k] ?? ""}
              onChange={(e) => {
                setV((x) => ({ ...x, [k]: e.target.value }));
                setSaved(false);
              }}
            />
          </label>
        ))}
      </div>
      {error && <div className="error" role="alert">{error}</div>}
      <button
        className="btn small primary"
        style={{ justifySelf: "start" }}
        disabled={busy}
        onClick={() =>
          run(async () => {
            await action("saveCoop", { name: "", ...v });
            setSaved(true);
            await app.reload();
          })
        }
      >
        {saved ? "Zapisano" : "Zapisz"}
      </button>
    </section>
  );
}
