import { expect, it } from "vitest";
import { parseHash, toHash, type Route } from "./route";

it("every screen has an address that leads back to it", () => {
  const all: Route[] = [{ tab: "cases" }, { tab: "cases", list: true }, { tab: "cases", caseId: 12 }, { tab: "cases", caseId: 12, draftId: "a_B-9" }, { tab: "rules" }, { tab: "stats" }, { tab: "settings" }];
  expect(all.map(toHash)).toEqual(["", "#sprawy", "#sprawa-12", "#sprawa-12/pismo-a_B-9", "#regulaminy", "#statystyki", "#ustawienia"]);
  expect(all.map((r) => parseHash(toHash(r)))).toEqual(all);
});

it("an unknown address is the start screen", () => {
  for (const x of ["#", "#sprawa-", "#sprawa-x", "#cokolwiek"]) expect(parseHash(x)).toEqual({ tab: "cases" });
});
