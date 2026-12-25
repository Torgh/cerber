/** Which saved data one case may use: the rules, the cooperative and the people of the demo count only for its own cases. */
import type { Db } from "./types";

type Shared = Partial<Pick<Db, "rules" | "deadlineRules" | "organRules" | "people" | "coop">>;

export function scopedDb<T extends Shared>(db: T, c?: { demo?: boolean }): T {
  if (c?.demo) return db;
  const own = <X extends { demo?: boolean }>(list: X[] | undefined) => (list?.some((x) => x.demo) ? list.filter((x) => !x.demo) : list);
  const out: T = { ...db };
  if (db.rules) out.rules = own(db.rules);
  if (db.deadlineRules) out.deadlineRules = own(db.deadlineRules);
  if (db.organRules) out.organRules = own(db.organRules);
  if (db.people) out.people = own(db.people);
  if (db.coop?.demo) out.coop = undefined;
  return out;
}
