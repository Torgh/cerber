"use client";
import { useMemo } from "react";
import { formatDate, plDays, plural } from "@/lib/dates";
import { stats, type Summary } from "@/lib/stats";
import type { AppState } from "./App";
import { CaseLink } from "./CaseLink";

function Tile({ n, label, tone }: { n: string; label: string; tone?: "late" | "ok" | "soon" }) {
  return (
    <div className="stat-tile">
      <div className={`n${tone ? ` tone-${tone}` : ""}`}>{n}</div>
      <div className="muted">{label}</div>
    </div>
  );
}

function Row({ name, s }: { name: string; s: Summary }) {
  return (
    <tr>
      <td>{name}</td>
      <td className="num">{s.letters}</td>
      <td className="num">{s.onTime}</td>
      <td className="num">{s.late || ""}</td>
      <td className="num">{s.pendingLate || ""}</td>
      <td className="num">{s.medianDays ?? "—"}</td>
      <td className="num">{s.incomplete || ""}</td>
      <td className="num">{s.formal || ""}</td>
    </tr>
  );
}

function Table({ title, rows }: { title: string; rows: { name: string; s: Summary }[] }) {
  if (!rows.length) return null;
  return (
    <div className="card">
      <h2>{title}</h2>
      <div style={{ overflowX: "auto" }}>
        <table className="stats">
          <thead>
            <tr>
              <th>
                <span className="sr-only">Grupa</span>
              </th>
              <th className="num">Pisma</th>
              <th className="num">W terminie</th>
              <th className="num">Po terminie</th>
              <th className="num">Bez odp. po terminie</th>
              <th className="num">Mediana dni</th>
              <th className="num">Niepełne</th>
              <th className="num">Braki formalne</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <Row key={r.name} name={r.name} s={r.s} />
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

export default function StatsView({ app }: { app: AppState }) {
  const { db, today } = app;
  const s = useMemo(() => stats(db, today), [db, today]);
  const t = s.total;
  return (
    <section className="rules">
      <div className="detail-inner">
        <h1 className="page-title">Jak odpowiada spółdzielnia</h1>
        {!s.records.length ? (
          <p className="muted">Nie ma jeszcze pism z terminem ani z odpowiedzią.</p>
        ) : (
          <>
            <div className="stat-tiles">
              <Tile n={`${t.onTime}/${t.answered}`} label="odpowiedzi w terminie" tone={t.answered && t.onTime / t.answered >= 0.8 ? "ok" : "soon"} />
              <Tile n={t.medianDays !== undefined ? String(t.medianDays) : "—"} label="dni do odpowiedzi (mediana)" />
              <Tile n={String(t.pendingLate)} label={`${plural(t.pendingLate, "pismo", "pisma", "pism")} bez odpowiedzi po terminie`} tone={t.pendingLate ? "late" : undefined} />
              <Tile n={String(t.incomplete)} label={plural(t.incomplete, "niepełna odpowiedź", "niepełne odpowiedzi", "niepełnych odpowiedzi")} tone={t.incomplete ? "soon" : undefined} />
              <Tile n={String(s.promises.moved)} label={`${plural(s.promises.moved, "przesunięcie obietnicy", "przesunięcia obietnic", "przesunięć obietnic")}${s.promises.broken ? `, ${s.promises.broken} po terminie` : ""}`} tone={s.promises.broken ? "late" : undefined} />
            </div>
            {t.maxLate && (
              <p className="muted">
                Najdłużej: {plDays(t.maxLate.days)} po terminie – <CaseLink app={app} id={t.maxLate.caseId}>#{t.maxLate.caseId}</CaseLink>, pismo z {formatDate(t.maxLate.letterDate)}.
              </p>
            )}
            {t.noDeadline && (
              <p className="muted">
                Bez terminu odpowiedzi: {t.noDeadline.letters} {plural(t.noDeadline.letters, "pismo", "pisma", "pism")}, mediana {plDays(t.noDeadline.medianDays)}, najdłużej {plDays(t.noDeadline.max.days)} (
                <CaseLink app={app} id={t.noDeadline.max.caseId}>#{t.noDeadline.max.caseId}</CaseLink>, pismo z {formatDate(t.noDeadline.max.letterDate)}). Nie wliczają się do odpowiedzi w terminie.
              </p>
            )}
            <Table title="Według lat (data mojego pisma)" rows={s.byYear.map((y) => ({ name: y.year, s: y.s }))} />
            <Table title="Według sygnatury (inicjały prowadzącego)" rows={s.byHandler.map((h) => ({ name: h.handler, s: h.s }))} />
            {s.promises.items.length > 0 && (
              <div className="card">
                <h2>Przesuwane obietnice</h2>
                <ul style={{ margin: 0, paddingLeft: 18 }}>
                  {s.promises.items.map((p, i) => (
                    <li key={i}>
                      <CaseLink app={app} id={p.caseId}>#{p.caseId}</CaseLink> {p.label}: {p.dates.map((d) => formatDate(d)).join(" → ")}
                      {p.broken ? <span className="tone-late"> ({p.broken}× po terminie)</span> : null}
                    </li>
                  ))}
                </ul>
              </div>
            )}
            <div className="card">
              <h2>Pisma</h2>
              <div style={{ overflowX: "auto" }}>
                <table className="stats">
                  <thead>
                    <tr>
                      <th>Sprawa</th>
                      <th>Moje pismo</th>
                      <th>Termin</th>
                      <th>Odpowiedź</th>
                      <th>Wynik</th>
                    </tr>
                  </thead>
                  <tbody>
                    {[...s.records].reverse().map((r) => (
                      <tr key={`${r.caseId}-${r.letter.id}`}>
                        <td>
                          <CaseLink app={app} id={r.caseId}>#{r.caseId}</CaseLink>
                        </td>
                        <td>
                          {formatDate(r.letter.date)} {r.letter.title}
                        </td>
                        <td>{r.due ? formatDate(r.due) : <span className="muted">bez terminu</span>}</td>
                        <td>
                          {r.reply ? (
                            `${formatDate(r.reply.date)}${r.reply.reference ? ` · ${r.reply.reference}` : ""}`
                          ) : r.doneAt ? (
                            <span className="muted">bez pisma – termin odhaczony {formatDate(r.doneAt)}</span>
                          ) : (
                            "—"
                          )}
                        </td>
                        <td>
                          <span className={r.late ? "tone-late" : r.pending || !r.due ? "muted" : "tone-ok"}>
                            {!r.due ? `po ${plDays(r.days!)}` : r.pending ? (r.late ? `brak, ${plDays(r.late)} po terminie` : "czeka") : r.late ? `${plDays(r.late)} po terminie` : "w terminie"}
                          </span>
                          {r.incomplete && <span className="tone-soon"> · niepełna</span>}
                          {r.formal.length > 0 && <span className="tone-late"> · {r.formal.join(", ")}</span>}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <p className="muted" style={{ marginBottom: 0 }}>
                Liczone od daty złożenia lub doręczenia mojego pisma do otrzymania odpowiedzi. Sprawy demo pomijane, gdy są własne.
              </p>
            </div>
          </>
        )}
      </div>
    </section>
  );
}
