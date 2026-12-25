import { describe, expect, it } from "vitest";
import { addDemo } from "./demo";
import { LAWS } from "./laws";
import * as ops from "./ops";
import { emptyFields } from "./presend";
import { setupItems } from "./setup";
import { emptyDb } from "./types";

const keys = (db: Parameters<typeof setupItems>[0]) => setupItems(db).map((x) => x.key);

describe("setup", () => {
  it("lists what letters lack, and shrinks as it is filled in", () => {
    const db = emptyDb();
    expect(keys(db)).toEqual(["coop", "people", "rules", "deadlines", "organs", "laws"]);
    ops.saveCoop(db, { name: "SM Testowa", address: "ul. Prosta 1", city: "Miasto" });
    expect(keys(db)).toEqual(["email", "people", "rules", "deadlines", "organs", "laws"]);
    ops.saveCoop(db, { name: "SM Testowa", address: "ul. Prosta 1", city: "Miasto", adminEmail: "adm@example.org" });
    const jan = ops.savePerson(db, { name: "Jan Testowy", role: "member" });
    expect(setupItems(db)[0]).toMatchObject({ key: "people", label: "Adres: Jan Testowy" });
    ops.savePerson(db, { id: jan.id, address: "ul. Prosta 2/3" });
    ops.addRules(db, { title: "Statut", kind: "statute", text: "§ 1. Ogólne.\n§ 2. Odwołania." });
    ops.setDeadlineRule(db, "defect", 30, "Statut § 1");
    ops.setOrganRule(db, "board", { appeal: { days: 14, source: "Statut § 2" } });
    expect(keys(db)).toEqual(["laws"]);
    for (const l of LAWS) ops.saveLaw(db, { title: l.title, sections: [{ ref: "Art. 1", text: "Treść" }], law: { act: l.act, text: l.act, date: "2026-01-01", checkedAt: "2026-01-01" } });
    expect(setupItems(db)).toEqual([]);
  });

  it("does not take the demo for the user's own data", () => {
    const db = emptyDb();
    addDemo(db, "2026-10-20");
    expect(keys(db)).toEqual(expect.arrayContaining(["coop", "people", "rules", "deadlines", "organs"]));
  });
});

describe("blanks in a letter", () => {
  it("finds placeholders and dotted lines, but not the line to sign on", () => {
    expect(emptyFields("[adres i kontakt]\nMiasto, dnia ........\n[adres i kontakt]")).toEqual(["[adres i kontakt]", "„Miasto, dnia …”"]);
    expect(emptyFields("Z poważaniem\n..........\n(podpis członka)")).toEqual([]);
    expect(emptyFields("Pismo z [1] przypisem, {data}")).toEqual([]);
  });
});
