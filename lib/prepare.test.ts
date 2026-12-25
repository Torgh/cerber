import { describe, expect, it } from "vitest";
import { nextStep } from "./nextStep";
import * as ops from "./ops";
import { caseStatus } from "./status";
import { emptyDb } from "./types";

/** A letter of 1 Oct with 14 days for the answer: late from 16 Oct. */
function waiting() {
  const db = emptyDb();
  const c = ops.createCase(db, { title: "Winda", category: "defect" });
  const { deadline } = ops.addEvent(db, c.id, { date: "2026-10-01", kind: "submitted", addressee: "admin", replyDeadline: { days: 14, basis: "manual" } });
  return { db, c, deadline: deadline! };
}

describe("letters prepared when a deadline passes", () => {
  it("prepares one reminder the day after, and only once", () => {
    const { db, c, deadline } = waiting();
    expect(ops.prepareLetters(db, "2026-10-15")).toEqual([]);
    const [{ draft }] = ops.prepareLetters(db, "2026-10-16");
    expect(draft).toMatchObject({ title: "Ponaglenie: Winda", kind: "reminder", addressee: "admin", auto: deadline.id });
    expect(draft.sentAt).toBeUndefined();
    expect(nextStep(c, caseStatus(c, "2026-10-16"))).toMatchObject({ primary: { type: "open-draft", draftId: draft.id } });
    expect(ops.prepareLetters(db, "2026-10-17")).toEqual([]);
    ops.deleteDraft(db, c.id, draft.id);
    expect(ops.prepareLetters(db, "2026-10-18")).toEqual([]);
  });

  it("starts again when the date is moved and missed again", () => {
    const { db, c, deadline } = waiting();
    ops.deleteDraft(db, c.id, ops.prepareLetters(db, "2026-10-16")[0].draft.id);
    ops.updateDeadline(db, c.id, deadline.id, { due: "2026-10-30", movedOn: "2026-10-17" });
    expect(ops.prepareLetters(db, "2026-10-20")).toEqual([]);
    expect(ops.prepareLetters(db, "2026-10-31")).toHaveLength(1);
  });

  it("goes to the Supervisory Board after an ignored reminder", () => {
    const { db, c } = waiting();
    const [{ draft }] = ops.prepareLetters(db, "2026-10-16");
    ops.sendDraft(db, c.id, draft.id, { date: "2026-10-16", kind: "reminder", replyDeadline: { days: 7, basis: "manual" } });
    expect(ops.prepareLetters(db, "2026-10-20")).toEqual([]);
    expect(ops.prepareLetters(db, "2026-10-24")[0].draft).toMatchObject({ kind: "appeal", addressee: "council" });
  });

  it("holds back while a reply waits to be read, and leaves closed, demo and outside cases alone", () => {
    const { db, c } = waiting();
    db.inbox.push({ id: "i", at: "", via: "drop", kind: "mail", files: [], subject: "Odp: Winda", date: "2026-10-16" });
    db.cases[0].title = "Winda staje"; // the subject must still lead to the case
    db.inbox[0].subject = "Odp: Winda staje";
    expect(ops.prepareLetters(db, "2026-10-20")).toEqual([]);
    db.inbox = [];
    c.demo = true;
    expect(ops.prepareLetters(db, "2026-10-20")).toEqual([]);
    c.demo = undefined;
    c.deadlines[0].authority = "Urząd";
    expect(ops.prepareLetters(db, "2026-10-20")).toEqual([]);
    c.deadlines[0].authority = undefined;
    c.stage = "closed";
    expect(ops.prepareLetters(db, "2026-10-20")).toEqual([]);
    c.stage = "waiting";
    expect(ops.prepareLetters(db, "2026-10-20")).toHaveLength(1);
  });

  it("asks whether the draft is still needed once the deadline is settled", () => {
    const { db, c } = waiting();
    const [{ draft }] = ops.prepareLetters(db, "2026-10-16");
    ops.addEvent(db, c.id, { date: "2026-10-17", kind: "response" });
    expect(nextStep(c, caseStatus(c, "2026-10-17"))).toMatchObject({ title: "Sprawdź, czy pismo jest jeszcze potrzebne", primary: { draftId: draft.id } });
  });
});
