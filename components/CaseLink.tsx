"use client";
import type { AppState } from "./App";

/** A link to a case that also leaves the rules / statistics tab, even when the address does not change. */
export function CaseLink({ app, id, className, title, children }: { app: AppState; id: number; className?: string; title?: string; children: React.ReactNode }) {
  return (
    <a
      href={`#sprawa-${id}`}
      className={className}
      title={title}
      onClick={(e) => {
        if (e.ctrlKey || e.metaKey || e.shiftKey) return;
        e.preventDefault();
        app.openCase(id);
      }}
    >
      {children}
    </a>
  );
}
