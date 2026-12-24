import { describe, expect, it } from "vitest";
import { addMonths, deadlineFrom, formatLong, plCount } from "./dates";
import { ladder } from "./escalation";
import { nextStep } from "./nextStep";
import * as ops from "./ops";
import { stats } from "./stats";
import { caseRank, caseStatus, deadlineState } from "./status";
import { emptyDb, type Case, type Db } from "./types";

function setup(category: ops.CaseInput["category"] = "complaint") {
  const db = emptyDb();
  ops.setDeadlineRule(db, category, 42, "Statut § 23 ust. 1");
  const c = ops.createCase(db, { title: "Sprawa", category });
  return { db, c };
}
const refuse = (db: Db, c: Case, date: string, signer: "board" | "admin" | "council" = "board") => {
  const { event } = ops.addEvent(db, c.id, { date, kind: "response" });
  return ops.saveAnalysis(db, c.id, event.id, { summary: "Odmowa.", decision: "refused", formal: { signer } });
};

describe("counting", () => {
  it("counts months to the same day, or the last one of a shorter month", () => {
    expect(addMonths("2026-11-30", 3)).toBe("2027-02-28");
    expect(addMonths("2026-01-15", 3)).toBe("2026-04-15");
    // 3 months and 14 days from 1 Sep: 15 Dec.
    expect(deadlineFrom("2026-09-01", 14, 3)).toBe("2026-12-15");
    expect(plCount({ months: 3, days: 14 })).toBe("3 mies. + 14 dni");
    expect(plCount({ days: 0 })).toBe("0 dni");
    expect(formatLong("2026-10-02")).toBe("2 października 2026 r.");
  });
});

describe("deadlines of the organs", () => {
  it("never gives an appeal the deadline of the category", () => {
    const { db, c } = setup();
    expect(ops.addEvent(db, c.id, { date: "2026-09-01", kind: "appeal" }).deadline).toBeUndefined();
    expect(caseStatus(c, "2026-09-02").flags).toContain("no-deadline");
    expect(nextStep(c, caseStatus(c, "2026-09-02"), db.deadlineRules[0])?.text).toContain("Rada Nadzorcza");
  });

  it("uses the council's own rule, and the category rule for the Board", () => {
    const { db, c } = setup();
    ops.setOrganRule(db, "council", { reply: { months: 3, days: 14, source: "Statut § 24 ust. 1" } });
    expect(ops.addEvent(db, c.id, { date: "2026-09-01", kind: "appeal" }).deadline).toMatchObject({ due: "2026-12-15", source: "Statut § 24 ust. 1", count: { months: 3, days: 14 } });
    expect(ops.addEvent(db, c.id, { date: "2026-09-01", kind: "letter", addressee: "council" }).deadline?.due).toBe("2026-12-15");
    expect(ops.addEvent(db, c.id, { date: "2026-09-01", kind: "letter", addressee: "board" }).deadline?.due).toBe("2026-10-13");
    expect(ops.addEvent(db, c.id, { date: "2026-09-01", kind: "letter", addressee: "external", authority: "PINB" }).deadline).toBeUndefined();
    expect(() => ops.addEvent(db, c.id, { date: "2026-09-01", kind: "letter", addressee: "external" })).toThrow("organu");
  });

  it("checks and clears rules", () => {
    const { db } = setup();
    expect(() => ops.setOrganRule(db, "council", { reply: { days: 0, source: "§ 1" } })).toThrow("dni");
    expect(() => ops.setOrganRule(db, "council", { reply: { days: 5, source: " " } })).toThrow("paragraf");
    expect(() => ops.setOrganRule(db, "x" as "board", {})).toThrow("organ");
    ops.setOrganRule(db, "board", { appeal: { days: 14, source: "§ 23 ust. 2" } });
    ops.setOrganRule(db, "board", { appeal: null });
    expect(db.organRules).toEqual([]);
  });

  it("starts my time to appeal after a refusal signed by the organ, and the appeal meets it", () => {
    const { db, c } = setup();
    ops.addEvent(db, c.id, { date: "2026-09-01", kind: "submitted" });
    expect(refuse(db, c, "2026-09-10").added).toEqual([]); // no rule, no guess
    ops.setOrganRule(db, "board", { appeal: { days: 14, source: "Statut § 23 ust. 2" } });
    expect(refuse(db, c, "2026-09-11", "admin").added).toEqual([]); // the administration is not an organ
    const { event, added } = refuse(db, c, "2026-09-14");
    expect(added).toMatchObject([{ party: "me", appeal: true, due: "2026-09-28" }]);
    ops.saveAnalysis(db, c.id, event.id, { summary: "x", decision: "refused", formal: { signer: "board" } });
    expect(c.deadlines.filter((d) => d.appeal)).toHaveLength(1);

    const l = ladder(db, c, "2026-09-20");
    expect(l.steps.find((s) => s.state === "next")).toMatchObject({ rung: "council", variant: "council", text: "odwołanie do 28 wrz 2026 (zostało 8 dni)" });
    expect(ladder(db, c, "2026-10-20").steps[2].text).toContain("minął");
    expect(nextStep(c, caseStatus(c, "2026-09-25"))?.primary).toMatchObject({ type: "compose", variant: "council" });
    const { event: appeal } = ops.addEvent(db, c.id, { date: "2026-09-20", kind: "appeal" });
    expect(c.deadlines.find((d) => d.appeal)).toMatchObject({ doneAt: "2026-09-20", doneEventId: appeal.id });
  });
});

describe("what a reply answers", () => {
  it("does not let an old reply close the deadline of a newer letter", () => {
    const { db, c } = setup();
    ops.addEvent(db, c.id, { date: "2026-09-01", kind: "submitted" });
    ops.addEvent(db, c.id, { date: "2025-03-01", kind: "response" });
    expect(c.deadlines[0].doneAt).toBeUndefined();
    expect(c.stage).toBe("waiting");
  });

  it("keeps the deadline running after an interim reply, and closes only what is answered", () => {
    const { db, c } = setup();
    const a = ops.addEvent(db, c.id, { date: "2026-09-01", kind: "submitted" }).deadline!;
    const b = ops.addEvent(db, c.id, { date: "2026-09-05", kind: "letter" }).deadline!;
    ops.addEvent(db, c.id, { date: "2026-09-10", kind: "response", answers: [] });
    expect([a.doneAt, b.doneAt, c.stage]).toEqual([undefined, undefined, "waiting"]);
    ops.addEvent(db, c.id, { date: "2026-09-12", kind: "response", answers: [b.id] });
    expect([a.doneAt, b.doneAt, c.stage]).toEqual([undefined, "2026-09-12", "waiting"]);
    ops.addEvent(db, c.id, { date: "2026-09-15", kind: "response" });
    expect([a.doneAt, c.stage]).toEqual(["2026-09-15", "answered"]);
  });

  it("keeps an outside body and the cooperative apart", () => {
    const { db, c } = setup();
    const coop = ops.addEvent(db, c.id, { date: "2026-09-01", kind: "submitted" }).deadline!;
    const city = ops.addEvent(db, c.id, { date: "2026-09-02", kind: "letter", authority: "Urząd miasta", replyDeadline: { days: 30, basis: "law" } }).deadline!;
    ops.addEvent(db, c.id, { date: "2026-09-10", kind: "response", authority: "Urząd miasta" });
    expect([coop.doneAt, city.doneAt]).toEqual([undefined, "2026-09-10"]);
    expect(stats(db, "2026-09-11").total.letters).toBe(1);
  });
});

describe("corrected dates", () => {
  it("moves the deadline with the letter, but not one set by hand", () => {
    const { db, c } = setup();
    const { event, deadline } = ops.addEvent(db, c.id, { date: "2026-09-01", kind: "submitted" });
    ops.updateEvent(db, c.id, event.id, { date: "2026-09-03" });
    expect(deadline!.due).toBe("2026-10-15");
    ops.updateDeadline(db, c.id, deadline!.id, { due: "2026-10-30" });
    ops.updateEvent(db, c.id, event.id, { date: "2026-09-04" });
    expect(deadline!.due).toBe("2026-10-30");
  });

  it("recognises a deadline saved before the count was kept, and moves the day it was met", () => {
    const { db, c } = setup();
    const { event, deadline } = ops.addEvent(db, c.id, { date: "2026-09-01", kind: "submitted" });
    delete deadline!.count;
    const reply = ops.addEvent(db, c.id, { date: "2026-09-20", kind: "response" }).event;
    ops.updateEvent(db, c.id, event.id, { date: "2026-09-03" });
    ops.updateEvent(db, c.id, reply.id, { date: "2026-09-22" });
    expect(deadline).toMatchObject({ due: "2026-10-15", doneAt: "2026-09-22" });
  });
});

describe("after a reminder", () => {
  it("waits for the reminder's own deadline, then goes one step up", () => {
    const { db, c } = setup();
    ops.addEvent(db, c.id, { date: "2026-09-01", kind: "submitted" });
    expect(caseStatus(c, "2026-10-20").flags).toContain("overdue");
    ops.addEvent(db, c.id, { date: "2026-10-20", kind: "reminder" });
    const s = caseStatus(c, "2026-10-21");
    expect(s.flags).not.toContain("overdue");
    expect(deadlineState(c.deadlines[0], "2026-10-21", c)).toMatchObject({ state: "late", chased: true });
    expect(s.next?.deadline.due).toBe("2026-12-01");
    expect(nextStep(c, caseStatus(c, "2026-12-10"))).toMatchObject({ title: "Skarga do Rady Nadzorczej", primary: { type: "compose", variant: "council" } });
  });

  it("brings a broken promise back when the answer to the reminder does not keep it", () => {
    const { db, c } = setup();
    ops.addDeadline(db, c.id, { party: "coop", label: "Naprawa", due: "2026-09-15", basis: "letter" }, "2026-09-01");
    ops.addEvent(db, c.id, { date: "2026-09-20", kind: "reminder" });
    expect(caseStatus(c, "2026-09-21").flags).not.toContain("overdue");
    ops.addEvent(db, c.id, { date: "2026-09-25", kind: "response" });
    expect(caseStatus(c, "2026-09-26").flags).toContain("overdue");
  });
});

describe("letters without a deadline and urgent cases", () => {
  it("counts the waiting time without calling it late or on time", () => {
    const { db, c } = setup();
    ops.addEvent(db, c.id, { date: "2026-01-01", kind: "submitted", replyDeadline: null });
    ops.addEvent(db, c.id, { date: "2026-05-09", kind: "response" });
    const t = stats(db, "2026-06-01").total;
    expect(t).toMatchObject({ letters: 0, answered: 0, onTime: 0, noDeadline: { letters: 1, medianDays: 128, max: { days: 128 } } });
  });

  it("puts an urgent case first", () => {
    const { db, c } = setup();
    ops.addEvent(db, c.id, { date: "2026-01-01", kind: "submitted" });
    const u = ops.createCase(db, { title: "Iskrzy", category: "defect", urgent: true });
    const rank = (x: Case) => caseRank(x, caseStatus(x, "2026-10-01"));
    expect(rank(u)).toBeLessThanOrEqual(rank(c));
    ops.addDraft(db, u.id, "x", "y");
    expect(rank(u)).toBeLessThan(rank(c));
    ops.updateCase(db, u.id, { urgent: false });
    expect(u.urgent).toBeUndefined();
  });
});
