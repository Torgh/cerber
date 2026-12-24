import { describe, expect, it } from "vitest";
import { checkCitations, unitText } from "./citations";
import { PB, USM } from "./laws.fixture";
import * as ops from "./ops";
import { canonRef, searchRules, splitLaw } from "./rules";
import { guessTopic, topicBasis, topicByKey } from "./topics";
import { emptyDb, type LawInfo } from "./types";

const law = (act: string): LawInfo => ({ act, text: "DU/2026/1", date: "2026-05-01", checkedAt: "2026-10-01" });
function base() {
  const db = emptyDb();
  ops.saveLaw(db, { title: "Prawo budowlane", sections: splitLaw(PB), law: law("DU/1994/414") });
  ops.saveLaw(db, { title: "Ustawa o spółdzielniach mieszkaniowych", sections: splitLaw(USM), law: law("DU/2001/27") });
  ops.addRules(db, { title: "Statut Spółdzielni", kind: "statute", text: "§ 1. A.\n§ 23. 1. Zarząd odpowiada w ciągu 28 dni.\n2. Odmowa wymaga uzasadnienia." });
  ops.addRules(db, { title: "Regulamin udostępniania dokumentów", kind: "rules", text: "§ 1. Zakres.\n§ 4. Wniosek składa członek." });
  ops.addRules(db, { title: "Regulamin porządku domowego", kind: "rules", text: "§ 1. Cisza.\n§ 9. Parkowanie." });
  return db;
}

describe("splitting an act", () => {
  it("drops the announcement, page headers and chapter headings, and keeps references inside their article", () => {
    const s = splitLaw(PB);
    expect(s.map((x) => x.ref)).toEqual(["Art. 1", "Art. 5", "Art. 61", "Art. 62", "Art. 62a", "Art. 70"]);
    expect(s[0].text).toBe("Ustawa normuje działalność budowlaną.");
    expect(s[1].text).toContain("technicznym.");
    expect(s[1].text).not.toMatch(/Rozdział|Utrzymanie|Dziennik/);
    expect(s[2].text).toContain("Art. 5 ust. 2");
  });

  it("turns [1] into a superscript and finds the article however it is written", () => {
    const s = splitLaw(USM);
    expect(s.map((x) => x.ref)).toEqual(["Art. 1", "Art. 4", "Art. 6¹", "Art. 7", "Art. 8", "Art. 8¹"]);
    for (const x of ["art. 8¹", "Art. 8[1]", "art.8^1"]) expect(canonRef(x)).toBe("art8^1");
    const db = base();
    expect(searchRules(db.rules, "art. 62")[0]).toMatchObject({ ref: "Art. 62" });
    expect(searchRules(db.rules, "art. 8¹")[0]).toMatchObject({ ref: "Art. 8¹" });
    expect(searchRules(db.rules, "§ 23")[0]).toMatchObject({ ref: "§ 23" });
  });
});

describe("units", () => {
  it("narrows an article to ust., pkt and lit.", () => {
    const a62 = splitLaw(PB)[3].text;
    expect(unitText(a62, "ust. 1 pkt 1 lit. c")).toBe("c) instalacji gazowych;");
    expect(unitText(a62, "ust. 1 pkt 2")).toMatch(/^2\) okresowej/);
    expect(unitText(a62, "ust. 2")).toMatch(/^2\. Kontrola/);
    expect(unitText(a62, "ust. 7")).toBeUndefined();
    expect(unitText(splitLaw(USM)[1].text, "ust. 4¹")).toContain("odrębnie");
  });
});

describe("checking citations", () => {
  const check = (t: string) => checkCitations(t, base().rules).map((c) => [c.raw, c.status, c.docTitle]);

  it("finds the document by its name before or after the number", () => {
    expect(check("Zgodnie z art. 62 ust. 1 pkt 2 ustawy Prawo budowlane kontrola jest wymagana.")).toEqual([["art. 62 ust. 1 pkt 2", "ok", "Prawo budowlane"]]);
    expect(check("Termin upłynął (Statut § 23 ust. 1).")).toEqual([["§ 23 ust. 1", "ok", "Statut Spółdzielni"]]);
    expect(check("Na podstawie § 4 Regulaminu udostępniania dokumentów wnoszę o kopie.")).toEqual([["§ 4", "ok", "Regulamin udostępniania dokumentów"]]);
    expect(check("- Regulamin porządku domowego § 9\n- art. 8¹ ust. 1 ustawy o spółdzielniach mieszkaniowych: prawo do kopii")).toEqual([
      ["§ 9", "ok", "Regulamin porządku domowego"],
      ["art. 8¹ ust. 1", "ok", "Ustawa o spółdzielniach mieszkaniowych"],
    ]);
  });

  it("reads joined numbers as one act", () => {
    expect(check("art. 61 i art. 62a Prawa budowlanego").map((x) => x[1])).toEqual(["ok", "ok"]);
    expect(check("art. 61 i 70 ustawy Prawo budowlane")).toEqual([
      ["art. 61", "ok", "Prawo budowlane"],
      ["art. 70", "ok", "Prawo budowlane"],
    ]);
  });

  it("knows which act \"tej ustawy\" is", () => {
    expect(check("art. 61 pkt 1 ustawy Prawo budowlane: zgodnie z art. 5 ust. 2 tej ustawy").map((x) => x[1])).toEqual(["ok", "ok"]);
    expect(check("- art. 61 ustawy Prawo budowlane: zasady z art. 5 ust. 2 tej ustawy\n- art. 62 ustawy Prawo budowlane: kontrola").map((x) => x[1])).toEqual(["ok", "ok", "ok"]);
  });

  it("says what is wrong with the others", () => {
    expect(check("art. 99 ustawy Prawo budowlane")[0][1]).toBe("no-section");
    expect(check("art. 62 ust. 9 ustawy Prawo budowlane")[0][1]).toBe("no-unit");
    expect(check("art. 144 Kodeksu cywilnego")[0]).toEqual(["art. 144", "no-doc", "Kodeks cywilny"]);
    expect(check("art. 15 ustawy o ochronie danych osobowych")[0][1]).toBe("no-doc");
    expect(check("Zgodnie z § 7 żądam naprawy.")[0][1]).toBe("unclear");
    expect(check("§ 4 Regulaminu")[0][1]).toBe("unclear"); // two sets of rules: which one?
    expect(check("Bez przepisów.")).toEqual([]);
  });
});

describe("topics", () => {
  it("recognises the problem from its description", () => {
    expect(guessTopic("Przepalona lampa na klatce, iskrzy").key).toBe("electric");
    expect(guessTopic("Woda cieknie z pionu, zaciek na suficie").key).toBe("leak");
    expect(guessTopic("Porzucony samochód bez tablic").key).toBe("vehicle");
    expect(guessTopic("coś innego").key).toBe("other");
  });

  it("gives only provisions that are in the database", () => {
    const { support, missing } = topicBasis(topicByKey("electric")!, base().rules);
    expect(support.map((s) => s.cite)).toContain("art. 62 ust. 1 pkt 2 ustawy Prawo budowlane");
    expect(missing).toEqual([]);
    expect(topicBasis(topicByKey("vehicle")!, base().rules)).toEqual({ support: [], missing: ["odpady"] });
  });
});

describe("saving an act again", () => {
  it("adds articles from the same text and replaces those of an older one", () => {
    const db = emptyDb();
    const part = (refs: string[], text: string) => ({ title: "PB", sections: refs.map((ref) => ({ ref, text: text + ref })), law: { ...law("DU/1994/414"), text, partial: true } });
    const doc = ops.saveLaw(db, part(["Art. 61", "Art. 62"], "DU/2025/1"));
    ops.saveLaw(db, part(["Art. 5"], "DU/2025/1"));
    expect(doc.sections.map((s) => s.ref)).toEqual(["Art. 5", "Art. 61", "Art. 62"]);
    ops.saveLaw(db, part(["Art. 61"], "DU/2026/1"));
    expect(db.rules).toHaveLength(1);
    expect(doc.sections).toEqual([{ ref: "Art. 61", text: "DU/2026/1Art. 61" }]);
    expect(() => ops.saveLaw(db, part([], "x"))).toThrow("artykułów");
  });
});
