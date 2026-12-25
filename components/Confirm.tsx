"use client";
import { useEffect, useState } from "react";
import { onAsk, type Asked } from "./ask";
import { Modal } from "./forms";

/** Shows the questions of `ask`, above any other dialog. */
export function Confirm() {
  const [q, setQ] = useState<Asked | null>(null);
  useEffect(() => {
    onAsk(setQ);
    return () => onAsk(undefined);
  }, []);
  if (!q) return null;
  const answer = (yes: boolean) => {
    setQ(null);
    q.answer(yes);
  };
  return (
    <Modal title={q.title} onClose={() => answer(false)} size="small">
      {q.text && <p style={{ margin: 0 }}>{q.text}</p>}
      <div className="actions">
        {/* The safe answer is the one Enter gives. */}
        <button className="btn" autoFocus onClick={() => answer(false)}>
          {q.no ?? "Anuluj"}
        </button>
        <button className={`btn ${q.danger ? "danger" : "primary"}`} onClick={() => answer(true)}>
          {q.yes}
        </button>
      </div>
    </Modal>
  );
}
