import { describe, expect, it } from "vitest";
import { plural } from "./dates";
import { needsAction, nextStep } from "./nextStep";
import * as ops from "./ops";
import { replyRecords } from "./stats";
import { caseStatus } from "./status";
import { emptyDb, type Case, type FileRef } from "./types";

const scan: FileRef = { id: "scan0001", name: "skan.pdf", mime: "application/pdf", size: 1 };
const step = (c: Case, today: string) => nextStep(c, caseStatus(c, today));

/** My letter on 1 Oct with a deadline of 14 days. */
function waiting() {
  const db = emptyDb();
  const c = ops.createCase(db, { title: "Przeciek", category: "defect" });
  ops.addEvent(db, c.id, { date: "2026-10-01", kind: "submitted", replyDeadline: { days: 14, basis: "manual" } });
  return { db, c };
}

function answered(nextStepText?: string) {
  const { db, c } = waiting();
  const { event } = ops.addEvent(db, c.id, { date: "2026-10-10", kind: "response", files: [scan] });
  ops.saveAnalysis(db, c.id, event.id, { summary: "Odpowiedź.", nextStep: nextStepText });
  return { db, c };
}

describe("next step", () => {
  it("counts a case that waits for the user, also one with a deadline of mine close by", () => {
    const { db, c } = waiting();
    const needs = (day: string) => needsAction(c, caseStatus(c, day));
    expect([needs("2026-10-05"), needs("2026-10-20")]).toEqual([false, true]);
    ops.addDeadline(db, c.id, { party: "me", label: "Zadzwonić", due: "2026-10-07", basis: "manual" }, "2026-10-02");
    expect(needs("2026-10-05")).toBe(true);
    ops.updateCase(db, c.id, { stage: "closed" });
    expect(needs("2026-10-20")).toBe(false);
  });

  it("starts with the letter, then waits, then asks for a reminder", () => {
    const db = emptyDb();
    expect(step(ops.createCase(db, { title: "Szkic", category: "other" }), "2026-10-01")?.primary).toMatchObject({ type: "event", kind: "submitted" });
    const { c } = waiting();
    expect(step(c, "2026-10-02")).toMatchObject({ kicker: "Czekamy", title: "Zostało 13 dni", secondary: undefined });
    expect(step(c, "2026-10-15")?.title).toBe("Termin mija dziś");
    expect(step(c, "2026-10-20")).toMatchObject({ tone: "late", primary: { type: "compose", variant: "reminder" }, secondary: { type: "event", kind: "reminder" } });
  });

  it("offers only a draft that has not been sent, and marks that draft as sent", () => {
    const { db, c } = waiting();
    const draft = ops.addDraft(db, c.id, "Ponaglenie", "Treść");
    expect(step(c, "2026-10-20")).toMatchObject({
      primary: { type: "open-draft", draftId: draft.id },
      secondary: { type: "event", kind: "reminder", draftId: draft.id },
    });
    draft.sentAt = "2026-10-16";
    expect(step(c, "2026-10-20")?.primary.type).toBe("compose");
  });

  it("does not suggest closing a case that still waits for a promise", () => {
    const { db, c } = answered("Poczekać na ankietę.");
    expect(step(c, "2026-10-12")).toMatchObject({ title: "Zdecyduj o dalszym kroku", primary: { type: "event" }, secondary: { type: "edit-case" } });
    ops.addDeadline(db, c.id, { party: "coop", label: "Ankieta", due: "2026-12-31", basis: "letter" }, "2026-10-10");
    const s = step(c, "2026-12-15")!;
    expect(s).toMatchObject({ kicker: "Czekamy", title: "Zostało 16 dni", primary: { type: "event", kind: "response" } });
    expect(s.text).toContain("Poczekać na ankietę.");
  });

  it("covers replies without advice, my deadlines and closed cases", () => {
    const { db, c } = answered();
    expect(step(c, "2026-10-12")).toMatchObject({ title: "Sprawa załatwiona?", primary: { type: "edit-case" } });
    expect(step(c, "2026-11-12")?.kicker).toBe("Bez ruchu od 33 dni");
    ops.addDeadline(db, c.id, { party: "me", label: "Odwołanie", due: "2026-12-10", basis: "manual" }, "2026-10-10");
    for (const [day, tone] of [["2026-10-12", "normal"], ["2026-12-08", "normal"], ["2026-12-20", "late"]])
      expect(step(c, day)).toMatchObject({ kicker: "Twój termin", title: "Odwołanie", tone, primary: { type: "done" } });
    ops.updateCase(db, c.id, { stage: "closed" });
    expect(step(c, "2026-12-20")).toBeNull();
  });
});

describe("small things the UI relies on", () => {
  it("picks the Polish plural", () => {
    const f = (n: number) => plural(n, "otwarta", "otwarte", "otwartych");
    expect([1, 2, 4, 5, 0, 12, 14, 22, 25, 102, 112].map(f)).toEqual(
      ["otwarta", "otwarte", "otwarte", "otwartych", "otwartych", "otwartych", "otwartych", "otwarte", "otwartych", "otwarte", "otwartych"],
    );
  });

  it("knows a deadline marked as met by hand from one met by a letter", () => {
    const { db, c } = waiting();
    ops.updateDeadline(db, c.id, c.deadlines[0].id, { doneAt: "2026-10-12" });
    expect(replyRecords(db, "2026-10-20")[0]).toMatchObject({ reply: undefined, doneAt: "2026-10-12", pending: false, late: 0 });
  });
});
