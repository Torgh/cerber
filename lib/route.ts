/** The address of every screen, after "#": so that Back, a refresh and a second tab lead where the user was. */
export type Tab = "cases" | "rules" | "stats" | "settings";

export interface Route {
  tab: Tab;
  /** The case on the screen; none: "Na dziś". */
  caseId?: number;
  /** The letter opened in that case. */
  draftId?: string;
  /** On a phone: the list of cases instead of "Na dziś". */
  list?: boolean;
}

const NAMES: Record<Exclude<Tab, "cases">, string> = { rules: "regulaminy", stats: "statystyki", settings: "ustawienia" };

export function toHash(r: Route): string {
  if (r.tab !== "cases") return `#${NAMES[r.tab]}`;
  if (r.caseId) return `#sprawa-${r.caseId}${r.draftId ? `/pismo-${r.draftId}` : ""}`;
  return r.list ? "#sprawy" : "";
}

export function parseHash(hash: string): Route {
  const name = hash.replace(/^#/, "");
  for (const t of Object.keys(NAMES) as (keyof typeof NAMES)[]) if (NAMES[t] === name) return { tab: t };
  const m = /^sprawa-(\d+)(?:\/pismo-([\w-]+))?$/.exec(name);
  if (m) return { tab: "cases", caseId: Number(m[1]), ...(m[2] ? { draftId: m[2] } : {}) };
  return name === "sprawy" ? { tab: "cases", list: true } : { tab: "cases" };
}
