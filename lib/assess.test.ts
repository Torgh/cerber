import { describe, expect, it } from "vitest";
import { POST as action } from "@/app/api/action/route";
import { askedPoints } from "./assess";
import { caseText } from "./format";
import { firstLetter } from "./letters";
import { nextStep } from "./nextStep";
import * as ops from "./ops";
import { mutate, readDb } from "./server/db";
import { caseStatus } from "./status";
import { withTempDataDir } from "./testUtils";
import { emptyDb } from "./types";

const pdf = { id: "plik123456", name: "a.pdf", mime: "application/pdf", size: 1 };

function answered(db = emptyDb()) {
  const l = firstLetter(db, { title: "Domofon", category: "defect", addressee: "board", facts: "Nie działa.", demands: ["naprawę domofonu", "podanie terminu naprawy"], support: [] });
  const { case: c, draft } = ops.startCase(db, { title: "Domofon", category: "defect", topic: "equipment", draft: l });
  ops.sendDraft(db, c.id, draft.id, { date: "2026-10-01", replyDeadline: { days: 14, basis: "manual" } });
  const { event } = ops.addEvent(db, c.id, { date: "2026-10-12", kind: "response", files: [pdf] });
  return { db, c, event };
}

describe("assessing a reply without Claude", () => {
  it("takes my demands from the letter that was sent", () => {
    const { db, c, event } = answered();
    expect(askedPoints(c, event)).toEqual(["naprawę domofonu", "podanie terminu naprawy"]);
    const other = ops.createCase(db, { title: "Bez pisma", category: "other" });
    expect(askedPoints(other, ops.addEvent(db, other.id, { date: "2026-10-12", kind: "response" }).event)).toEqual([]);
    c.drafts[0].body = "Pismo bez listy żądań.";
    expect(askedPoints(c, event)).toEqual([]);
  });

  it("is the first thing the case asks for, with Claude as the other way", () => {
    const { c, event } = answered();
    expect(nextStep(c, caseStatus(c, "2026-10-13"))).toMatchObject({ primary: { type: "assess", eventId: event.id }, secondary: { type: "ask" } });
  });
});

describe("the assessment saved from the app", () => {
  withTempDataDir();
  const save = (analysis: object, eventId: string) =>
    action(new Request("http://127.0.0.1:3200/api/action", { method: "POST", headers: { "Content-Type": "application/json", Origin: "http://127.0.0.1:3200" }, body: JSON.stringify({ op: "saveAnalysis", args: { caseId: 1, eventId, analysis } }) }));

  it("unblocks the case, starts my time to appeal and watches the promises", async () => {
    const id = await mutate((db) => {
      ops.setOrganRule(db, "board", { appeal: { days: 30, source: "Statut § 14" } });
      return answered(db).event.id;
    });
    const res = await save({ summary: "", points: [{ point: "naprawę domofonu", answered: "no", gap: "refused" }], decision: "refused", formal: { signer: "board" }, commitments: [{ label: "Przegląd", due: "2026-12-30" }] }, id);
    expect(res.status).toBe(200);
    const db = await readDb();
    const c = db.cases[0];
    const st = caseStatus(c, "2026-10-13");
    expect(st.toAnalyze).toEqual([]);
    expect(st.flags).toContain("incomplete");
    expect(c.deadlines.map((d) => [d.label, d.party, d.due])).toEqual(expect.arrayContaining([["Przegląd", "coop", "2026-12-30"], ["Odwołanie do Rady Nadzorczej", "me", "2026-11-12"]]));
    expect(caseText(c, "2026-10-13", db)).toContain("Ocena użytkownika: przeczytane");
  });

  it("left empty means the reply has been read", async () => {
    const id = await mutate((db) => answered(db).event.id);
    await save({ summary: "" }, id);
    const c = (await readDb()).cases[0];
    expect(c.events.at(-1)!.analysis).toMatchObject({ by: "user", summary: "" });
    expect(caseStatus(c, "2026-10-13").flags).toEqual([]);
  });
});
