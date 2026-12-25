/** Finding a case by any word of it: its letters, notes and what the analyses say. */
import { fold } from "./rules";
import type { Case } from "./types";

export function caseMatches(c: Case, query: string): boolean {
  const text = fold(
    [
      `#${c.id}`,
      c.title,
      c.description,
      ...c.events.flatMap((e) => [e.title, e.reference, e.authority, e.description, ...e.files.map((f) => f.name), e.analysis?.summary, ...(e.analysis?.points ?? []).flatMap((p) => [p.point, p.note])]),
      ...c.drafts.flatMap((d) => [d.title, d.body]),
      ...c.deadlines.map((d) => d.label),
      ...(c.observations ?? []).flatMap((o) => [o.what, o.value, o.note]),
      ...(c.costs ?? []).map((x) => x.label),
    ]
      .filter(Boolean)
      .join("\n"),
  );
  return fold(query).split(/\s+/).filter(Boolean).every((w) => text.includes(w));
}
