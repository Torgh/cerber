/** What to fill in once, so that letters come out complete: the cooperative, addresses, acts and the statute's deadlines. */
import { LAWS } from "./laws";
import type { Db } from "./types";

export type SetupKey = "coop" | "email" | "people" | "rules" | "deadlines" | "organs" | "laws";

export interface SetupItem {
  key: SetupKey;
  label: string;
  why: string;
}

/** Steps still to do, the ones that leave blanks in every letter first. The demo counts as no data of one's own. */
export function setupItems(db: Db): SetupItem[] {
  const out: SetupItem[] = [];
  const add = (missing: boolean, key: SetupKey, label: string, why: string) => {
    if (missing) out.push({ key, label, why });
  };
  const coop = db.coop?.demo ? undefined : db.coop;
  const people = db.people.filter((p) => !p.demo);
  const writers = people.filter((p) => p.role !== "other");
  const bare = writers.filter((p) => !p.address);
  const rules = db.rules.filter((r) => !r.demo && !r.supersededBy);
  add(!coop?.address || !coop.city, "coop", "Dane spółdzielni", "Nazwa, adres i miejscowość do nagłówka każdego pisma.");
  add(!!coop && !coop.email && !coop.adminEmail, "email", "E-mail spółdzielni lub administracji", "Bez niego gotowy e-mail nie ma adresata.");
  add(!writers.length || bare.length > 0, "people", writers.length ? `Adres: ${bare.map((p) => p.name).join(", ")}` : "Osoba, która pisze do spółdzielni", "Imię, nazwisko i adres nadawcy.");
  add(!rules.some((r) => r.kind === "statute" || r.kind === "rules"), "rules", "Statut i regulaminy", "Z nich wynikają terminy i podstawy pism.");
  add(!db.deadlineRules.some((r) => !r.demo), "deadlines", "Terminy odpowiedzi", "Ile dni ma spółdzielnia na odpowiedź, według statutu.");
  add(!db.organRules.some((r) => r.appeal && !r.demo), "organs", "Terminy odwołań", "Ile dni masz na odwołanie. Bez reguły Cerber nie przypilnuje tego terminu.");
  add(LAWS.some((l) => !db.rules.some((r) => r.law?.act === l.act)), "laws", "Ustawy z API Sejmu", "Przepis trafia do pisma tylko wtedy, gdy jest w bazie.");
  return out;
}
