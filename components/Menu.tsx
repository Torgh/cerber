"use client";
import { useEffect, useRef, useState } from "react";
import { More } from "./icons";

export interface MenuItem {
  label: string;
  danger?: boolean;
  run: () => void;
}

/** "⋯" with the less frequent actions; closes on a choice, Escape, a click outside or when the focus leaves. */
export function Menu({ label, items }: { label: string; items: MenuItem[] }) {
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!open) return;
    const onDown = (e: PointerEvent) => {
      if (!root.current?.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      setOpen(false);
      trigger.current?.focus();
    };
    window.addEventListener("pointerdown", onDown);
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("pointerdown", onDown);
      window.removeEventListener("keydown", onKey);
    };
  }, [open]);
  return (
    <div
      className="menu"
      ref={root}
      onBlur={(e) => {
        if (e.relatedTarget && !e.currentTarget.contains(e.relatedTarget)) setOpen(false);
      }}
    >
      <button ref={trigger} className="menu-btn" aria-label={label} title="Więcej" aria-expanded={open} onClick={() => setOpen((v) => !v)}>
        <More size={18} />
      </button>
      {open && (
        <div className="menu-list">
          {items.map((i) => (
            <button
              key={i.label}
              className={i.danger ? "danger" : undefined}
              onClick={() => {
                setOpen(false);
                trigger.current?.focus(); // a dialog opened from here gives the focus back to "⋯"
                i.run();
              }}
            >
              {i.label}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
