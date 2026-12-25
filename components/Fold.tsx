"use client";
import { useState } from "react";

/** A panel that opens on a click; closed, its header still says what is inside. */
export function Fold({ title, note, open: first = false, className = "", children }: { title: string; note?: string; open?: boolean; className?: string; children: React.ReactNode }) {
  const [open, setOpen] = useState(first);
  return (
    <details className={`panel fold ${className}`} open={open} onToggle={(e) => e.target === e.currentTarget && setOpen(e.currentTarget.open)}>
      <summary>
        <h2 className="label">{title}</h2>
        {note && <span className="muted">{note}</span>}
      </summary>
      {children}
    </details>
  );
}
