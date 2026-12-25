"use client";
import { useState } from "react";
import { formatDate } from "@/lib/dates";
import { inboxMatches, inboxTitle } from "@/lib/inbox";
import type { InboxItem } from "@/lib/types";
import { action, fileUrl, toInbox } from "./api";
import type { AppState } from "./App";
import { useSubmit } from "./forms";
import * as I from "./icons";

function Item({ app, item }: { app: AppState; item: InboxItem }) {
  const matches = inboxMatches(app.db, item);
  const [chosen, setChosen] = useState<number | "" | undefined>();
  const target = chosen ?? matches[0]?.caseId ?? "";
  const why = matches.find((m) => m.caseId === target)?.why;
  const { busy, error, run } = useSubmit();
  const cases = [...app.db.cases].sort((a, b) => Number(a.stage === "closed") - Number(b.stage === "closed") || b.id - a.id);
  const add = target ? (
    <button className="btn small primary" onClick={() => app.openCase(target, { type: "inbox", itemId: item.id, label: "" })}>
      Dodaj do #{target}
    </button>
  ) : null;
  return (
    <li>
      <strong>{inboxTitle(item)}</strong>
      <div className="muted">
        {[item.from, formatDate(item.date ?? item.at.slice(0, 10)), item.reference && `sygn. ${item.reference}`, item.via === "folder" && "z folderu"].filter(Boolean).join(" · ")}
      </div>
      <div className="files">
        {item.files.map((f) => (
          <span key={f.id} className="file">
            <a href={fileUrl(f.id)} target="_blank" rel="noreferrer">
              <I.Clip size={14} /> {f.name}
            </a>
          </span>
        ))}
      </div>
      <div className="inbox-drop">
        <select aria-label="Sprawa" value={target} onChange={(e) => setChosen(e.target.value ? Number(e.target.value) : "")}>
          <option value="">wybierz sprawę</option>
          {cases.map((c) => (
            <option key={c.id} value={c.id}>
              #{c.id} {c.title}
              {c.stage === "closed" ? " (zamknięta)" : ""}
            </option>
          ))}
        </select>
        {add}
        <button className={`btn small${add ? "" : " primary"}`} onClick={() => app.newCase(item)}>
          Nowa sprawa
        </button>
        <button
          className="btn small danger"
          disabled={busy}
          onClick={() =>
            confirm(`Usunąć „${inboxTitle(item)}” ze skrzynki razem z plikami?`) &&
            run(async () => {
              await action("deleteInbox", { id: item.id });
              await app.reload();
            })
          }
        >
          Usuń
        </button>
        {why && <span className="muted">Pasuje: {why}</span>}
      </div>
      {error && <div className="error">{error}</div>}
    </li>
  );
}

/** Skrzynka: whatever came in, dropped here or found in the watched folder, waiting for its case. */
export function InboxPanel({ app }: { app: AppState }) {
  const items = [...app.db.inbox].reverse();
  const [note, setNote] = useState("");
  const [over, setOver] = useState(false);
  const { busy, error, run } = useSubmit();
  const take = (files: File[]) =>
    run(async () => {
      await toInbox(files, note);
      setNote("");
      await app.reload();
    });
  return (
    <section
      className={`panel inbox${over ? " over" : ""}`}
      aria-label="Skrzynka"
      onDragOver={(e) => {
        e.preventDefault();
        setOver(true);
      }}
      onDragLeave={(e) => !e.currentTarget.contains(e.relatedTarget as Node | null) && setOver(false)}
      onDrop={(e) => {
        e.preventDefault();
        setOver(false);
        if (e.dataTransfer.files.length) void take([...e.dataTransfer.files]);
      }}
    >
      <h2 className="label" style={{ margin: 0 }}>
        Skrzynka{items.length ? ` · ${items.length}` : ""}
      </h2>
      <form
        className="inbox-drop"
        onSubmit={(e) => {
          e.preventDefault();
          if (note.trim()) void take([]);
        }}
      >
        <input type="text" aria-label="Co się dzieje" placeholder="Co się dzieje? Jedno zdanie, ze zdjęciem lub bez" value={note} onChange={(e) => setNote(e.target.value)} />
        <label className="btn small file-pick">
          Zdjęcie, skan lub e-mail
          <input
            type="file"
            multiple
            disabled={busy}
            accept=".pdf,image/*,.txt,.doc,.docx,.odt,.msg,.eml"
            onChange={(e) => {
              const files = [...(e.target.files ?? [])];
              e.target.value = "";
              if (files.length) void take(files);
            }}
          />
        </label>
        <button className="btn small" disabled={busy || !note.trim()}>
          Dodaj
        </button>
      </form>
      {!items.length && <div className="muted">Upuść tu e-mail (.msg, .eml), skan albo zdjęcie. Cerber zaproponuje sprawę i odczyta daty.</div>}
      {error && <div className="error">{error}</div>}
      {items.length > 0 && (
        <ul>
          {items.map((x) => (
            <Item key={x.id} app={app} item={x} />
          ))}
        </ul>
      )}
    </section>
  );
}
