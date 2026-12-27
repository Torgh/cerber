"use client";
import { useState } from "react";
import type { FileRef } from "@/lib/types";
import { fileUrl } from "./api";

/** What every browser shows by itself; the rest opens in its own program. */
const IMAGE = /^image\/(jpeg|png|webp|gif)$/;
const FRAME = /^(application\/pdf|text\/plain)$/;

export const viewable = (f: FileRef) => IMAGE.test(f.mime) || FRAME.test(f.mime);

/** Scans to look at while filling in a form beside them. */
export function FileViewer({ files }: { files: FileRef[] }) {
  const [id, setId] = useState((files.find(viewable) ?? files[0]).id);
  const [large, setLarge] = useState(false);
  const f = files.find((x) => x.id === id) ?? files[0];
  return (
    <section className="viewer" aria-label="Skan odpowiedzi">
      <div className="toolbar">
        {files.length > 1 &&
          files.map((x) => (
            <button key={x.id} type="button" className="btn small" aria-pressed={x.id === f.id} onClick={() => setId(x.id)}>
              {x.name}
            </button>
          ))}
        {IMAGE.test(f.mime) && (
          <button type="button" className="btn small" aria-pressed={large} onClick={() => setLarge(!large)}>
            Powiększ
          </button>
        )}
        <a className="btn small" href={fileUrl(f.id)} target="_blank" rel="noreferrer">
          Otwórz osobno
        </a>
      </div>
      {/* Focusable, so that a long scan scrolls from the keyboard. */}
      <div className="viewer-page" role="group" aria-label="Podgląd" tabIndex={0}>
        {IMAGE.test(f.mime) ? (
          // eslint-disable-next-line @next/next/no-img-element -- a private local scan, not a page asset
          <img src={fileUrl(f.id)} alt={`Skan: ${f.name}`} className={large ? "large" : undefined} />
        ) : FRAME.test(f.mime) ? (
          <iframe src={fileUrl(f.id)} title={f.name} />
        ) : (
          <p className="muted">Tego pliku nie da się tu pokazać. Otwórz go osobno.</p>
        )}
      </div>
    </section>
  );
}
