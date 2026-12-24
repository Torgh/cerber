import type { Check } from "@/lib/presend";

const MARK = { bad: ["✗", "mark-no", "do poprawy"], warn: ["!", "mark-partly", "sprawdź"], ok: ["✓", "mark-yes", "w porządku"] } as const;

/** The list of things checked before a letter goes out. */
export function Checks({ items }: { items: Check[] }) {
  return (
    <ul className="checks">
      {items.map((x, i) => (
        <li key={i}>
          <span className={MARK[x.level][1]} aria-label={MARK[x.level][2]}>
            {MARK[x.level][0]}
          </span>
          <span>{x.text}</span>
        </li>
      ))}
    </ul>
  );
}
