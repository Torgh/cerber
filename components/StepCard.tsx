"use client";
import { useState } from "react";
import type { Step, StepAction } from "@/lib/nextStep";

/** Copies text and remembers for a moment what was copied. */
export function useCopy() {
  const [copied, setCopied] = useState<string | null>(null);
  const copy = async (text: string) => {
    await navigator.clipboard.writeText(text);
    setCopied(text);
    setTimeout(() => setCopied(null), 1500);
  };
  return { copied, copy };
}

export function StepCard({ step, copied, onRun, className = "", of }: { step: Step; copied: string | null; onRun: (a: StepAction) => void; className?: string; /** The case, where steps of several are shown. */ of?: string }) {
  const label = (a: StepAction) => (a.type === "ask" && copied === a.command ? "Skopiowano ✓" : a.label);
  const { primary, secondary } = step;
  return (
    <section className={`panel next-step${step.tone === "late" ? " late" : ""} ${className}`} aria-label={of ? `Następny krok: ${of}` : "Następny krok"}>
      <div className="label" style={{ color: step.tone === "late" ? "var(--late-text)" : "var(--soon)" }}>
        {step.kicker}
      </div>
      <h2>{step.title}</h2>
      <p>{step.text}</p>
      <div className="actions">
        <button className="btn primary" onClick={() => onRun(primary)}>
          {label(primary)}
        </button>
        {secondary && (
          <button className="btn" onClick={() => onRun(secondary)}>
            {label(secondary)}
          </button>
        )}
      </div>
    </section>
  );
}
