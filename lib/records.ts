/** What a case gathers beside letters: repeated observations and money. */
import { COST_LABEL, type Case, type Cost, type Observation } from "./types";

/** Six weeks to sue over a resolution of the General Meeting (checked in the text of the act, Dz.U. 2026 poz. 521). */
export const SUIT_SOURCE = "art. 42 § 6 ustawy Prawo spółdzielcze";

/** Grosze as "1 234,50 zł". */
export function money(grosze: number): string {
  const [zl, gr] = (Math.abs(grosze) / 100).toFixed(2).split(".");
  return `${grosze < 0 ? "-" : ""}${zl.replace(/\B(?=(\d{3})+$)/g, " ")},${gr} zł`;
}

/** "1 234,50" or "80 zł" in grosze; undefined when it is not an amount. */
export function parseMoney(s: string): number | undefined {
  const t = s.replace(/\s|zł/gi, "").replace(",", ".");
  return /^\d{1,9}(\.\d{1,2})?$/.test(t) ? Math.round(Number(t) * 100) : undefined;
}

const byDate = <T extends { date: string; time?: string }>(list: T[] | undefined): T[] => [...(list ?? [])].sort((a, b) => `${a.date} ${a.time ?? ""}`.localeCompare(`${b.date} ${b.time ?? ""}`));

export const observationsOf = (c: Case): Observation[] => byDate(c.observations);
export const costsOf = (c: Case): Cost[] => byDate(c.costs);

/** What is still to be paid back: costs and damage less what was returned. */
export const claimTotal = (c: Case): number => (c.costs ?? []).reduce((s, x) => s + (x.kind === "paid" ? -x.amount : x.amount), 0);

export const costText = (x: Cost) => `${x.label} (${COST_LABEL[x.kind]}): ${money(x.amount)}`;
