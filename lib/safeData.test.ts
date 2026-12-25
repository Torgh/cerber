/** The user's own data stays theirs: no demo rules in it, no impossible dates, nothing typed or received that goes unnoticed. */
import { describe, expect, it } from "vitest";
import { addDays, today } from "./dates";
import { addDemo, dropLeaks, hasLeaks, removeDemo } from "./demo";
import { firstLetter, replyLetter } from "./letters";
import { nextStep } from "./nextStep";
import * as ops from "./ops";
import { caseMatches } from "./search";
import { caseRank, caseStatus } from "./status";
import { takeDropped } from "./server/inbox";
import { withTempDataDir } from "./testUtils";
import { demandsFor, guessTopic, guessUrgent, topicByKey } from "./topics";
import { emptyDb, type Db } from "./types";

const pdf = { id: "plik123456", name: "a.pdf", mime: "application/pdf", size: 1 };
const own = (db: Db) => ops.createCase(db, { title: "Moja sprawa", category: "defect" });

describe("demo rules", () => {
  it("do not count for my own cases while the demo is loaded", () => {
    const db = emptyDb();
    addDemo(db, today());
    const c = own(db);
    expect(ops.addEvent(db, c.id, { date: "2026-11-02", kind: "submitted" }).deadline).toBeUndefined();
    expect(caseStatus(c, "2026-11-20").flags).toContain("no-deadline");
    const letter = firstLetter(db, { title: "Drzwi", category: "defect", addressee: "board", facts: "Nie zamykają się.", demands: ["naprawę"], support: [] });
    expect(letter.body).toContain("[nazwa spółdzielni]");
    expect(letter.body).not.toContain("Regulamin");
    // The demo's own cases still have them.
    const demo = db.cases.find((x) => x.demo)!;
    expect(ops.addEvent(db, demo.id, { date: "2026-11-02", kind: "submitted" }).deadline?.source).toContain("DEMO");
    expect(replyLetter(db, demo, today(), { variant: "reminder" }).body).toContain("Przykładowa");
  });

  it("give me no time to appeal", () => {
    const db = emptyDb();
    addDemo(db, today());
    const c = own(db);
    ops.addEvent(db, c.id, { date: "2026-11-02", kind: "submitted" });
    const { event } = ops.addEvent(db, c.id, { date: "2026-11-10", kind: "response" });
    expect(ops.saveAnalysis(db, c.id, event.id, { summary: "Odmowa.", decision: "refused", formal: { signer: "board" } }).added).toEqual([]);
  });

  it("that got into my cases before are taken out, with the letter prepared because of them", () => {
    const db = emptyDb();
    const c = own(db);
    const { deadline } = ops.addEvent(db, c.id, { date: "2026-10-01", kind: "submitted", replyDeadline: { days: 14, basis: "rules", source: "Regulamin usuwania usterek § 4 (DEMO)" } });
    const auto = ops.addDraft(db, c.id, "Ponaglenie", "…");
    auto.auto = deadline!.id;
    ops.addDeadline(db, c.id, { party: "coop", label: "Obietnica", due: "2027-01-10", basis: "letter" }, today());
    expect(hasLeaks(db)).toBe(true);
    expect(dropLeaks(db)).toBe(1);
    expect(c.deadlines.map((d) => d.label)).toEqual(["Obietnica"]);
    expect(c.drafts).toEqual([]);
    expect(caseStatus(c, "2026-11-20").flags).toContain("no-deadline");
    expect(dropLeaks(db)).toBe(0);
    removeDemo(db);
    expect(db.cases).toHaveLength(1);
  });
});

describe("dates", () => {
  it("refuses what cannot have happened yet, but lets a visit be planned", () => {
    const db = emptyDb();
    const c = own(db);
    const tomorrow = addDays(today(), 1);
    for (const kind of ["submitted", "response", "call"] as const) expect(() => ops.addEvent(db, c.id, { date: tomorrow, kind })).toThrow(/jeszcze nie nadeszła/);
    expect(() => ops.addEvent(db, c.id, { date: "2062-10-01", kind: "inspection" })).toThrow(/Sprawdź rok/);
    expect(() => ops.addEvent(db, c.id, { date: "0206-10-01", kind: "note" })).toThrow(/pomyłka w roku/);
    expect(ops.addEvent(db, c.id, { date: tomorrow, kind: "inspection" }).event.date).toBe(tomorrow);
    expect(c.events).toHaveLength(1);
  });

  it("refuses a letter dated after it was received", () => {
    const db = emptyDb();
    const c = own(db);
    expect(() => ops.addEvent(db, c.id, { date: "2026-10-10", letterDate: "2026-10-12", kind: "response" })).toThrow(/późniejsza niż data otrzymania/);
    const { event } = ops.addEvent(db, c.id, { date: "2026-10-10", letterDate: "2026-10-08", kind: "response" });
    expect(() => ops.updateEvent(db, c.id, event.id, { date: "2026-10-05" })).toThrow(/późniejsza/);
    expect(event.date).toBe("2026-10-10");
    // An old mistake does not block other corrections.
    event.letterDate = "2026-11-11";
    expect(ops.updateEvent(db, c.id, event.id, { title: "Odpowiedź Zarządu", letterDate: "2026-11-11" }).title).toBe("Odpowiedź Zarządu");
  });
});

describe("a wrong kind of event", () => {
  it("is corrected together with its deadlines", () => {
    const db = emptyDb();
    ops.setDeadlineRule(db, "defect", 14, "Regulamin § 4");
    const c = own(db);
    const { event: sent } = ops.addEvent(db, c.id, { date: "2026-10-01", kind: "submitted" });
    const { event: note } = ops.addEvent(db, c.id, { date: "2026-10-09", kind: "note", files: [pdf] });
    ops.updateEvent(db, c.id, note.id, { kind: "response" });
    expect(c.events.map((e) => [e.id, e.kind, e.title])).toEqual([[sent.id, "submitted", "Zgłoszenie"], [note.id, "response", "Odpowiedź spółdzielni"]]);
    expect(c.stage).toBe("answered");
    expect(c.deadlines[0]).toMatchObject({ doneAt: "2026-10-09", doneEventId: note.id });
    ops.updateEvent(db, c.id, note.id, { kind: "call" });
    expect(c.stage).toBe("waiting");
    expect(c.deadlines[0].doneAt).toBeUndefined();
    expect(note.files).toEqual([pdf]);
    ops.updateEvent(db, c.id, note.id, { kind: "visit" });
    expect(note.title).toBe("Wizyta");
  });

  it("takes the rule of the new kind, keeps a time set by hand, and an old letter does not move the case", () => {
    const db = emptyDb();
    ops.setDeadlineRule(db, "defect", 14, "Regulamin § 4");
    ops.setOrganRule(db, "council", { reply: { months: 2, source: "Statut § 40" } });
    const c = own(db);
    const { event, deadline } = ops.addEvent(db, c.id, { date: "2026-10-01", kind: "submitted" });
    ops.updateEvent(db, c.id, event.id, { kind: "appeal", addressee: "council" });
    expect(c.deadlines).toHaveLength(1);
    expect(c.deadlines[0]).toMatchObject({ id: deadline!.id, source: "Statut § 40", due: "2026-12-01", fromEventId: event.id });
    expect(c.stage).toBe("escalated");
    const { event: hand } = ops.addEvent(db, c.id, { date: "2026-11-02", kind: "letter", replyDeadline: { days: 7, basis: "manual" } });
    ops.updateEvent(db, c.id, hand.id, { kind: "reminder" });
    expect(c.deadlines.find((d) => d.fromEventId === hand.id)).toMatchObject({ basis: "manual", due: "2026-11-09" });
    ops.updateCase(db, c.id, { stage: "answered" });
    ops.updateEvent(db, c.id, event.id, { kind: "submitted" });
    expect(c.stage).toBe("answered");
  });

  it("cannot make a letter sent from a draft anything else", () => {
    const db = emptyDb();
    const c = own(db);
    const d = ops.addDraft(db, c.id, "Pismo", "Treść");
    const { event } = ops.sendDraft(db, c.id, d.id, { date: "2026-10-01" });
    expect(() => ops.updateEvent(db, c.id, event.id, { kind: "note" })).toThrow(/z projektu/);
    ops.updateEvent(db, c.id, event.id, { kind: "reminder" });
    expect(event.draftId).toBe(d.id);
  });
});

describe("a reply to a closed case", () => {
  it("asks whether to reopen it and keeps the outcome until then", () => {
    const db = emptyDb();
    const c = own(db);
    ops.addEvent(db, c.id, { date: "2026-10-01", kind: "submitted" });
    ops.updateCase(db, c.id, { stage: "closed", outcome: "partly" });
    ops.addEvent(db, c.id, { date: "2026-09-01", kind: "response", title: "Stare pismo" });
    expect(caseStatus(c, "2026-11-01").flags).toEqual([]);
    ops.addEvent(db, c.id, { date: "2026-10-20", kind: "response", files: [pdf] });
    const st = caseStatus(c, "2026-11-01");
    expect(st.flags).toEqual(["late-reply"]);
    expect(caseRank(c, st)).toBe(1);
    expect(nextStep(c, st)).toMatchObject({ primary: { type: "stage", stage: "answered" }, secondary: { stage: "closed" } });
    ops.updateCase(db, c.id, { stage: "closed" });
    expect(c.outcome).toBe("partly");
    expect(nextStep(c, caseStatus(c, "2026-11-01"))).toBeNull();
    const { event } = ops.addEvent(db, c.id, { date: "2026-10-25", kind: "response" });
    ops.deleteEvent(db, c.id, event.id);
    expect(c.lateReply).toBeUndefined();
  });
});

describe("search", () => {
  it("looks into letters, notes and analyses, in any order of words", () => {
    const db = emptyDb();
    const c = own(db);
    ops.addDraft(db, c.id, "Ponaglenie", "Proszę o wymianę uszczelki przy pionie.");
    ops.addEvent(db, c.id, { date: "2026-10-01", kind: "call", description: "Hydraulik przyjdzie w środę" });
    expect(caseMatches(c, "pionie uszczelki")).toBe(true);
    expect(caseMatches(c, "SRODE")).toBe(true);
    expect(caseMatches(c, "winda")).toBe(false);
  });
});

describe("urgency and demands", () => {
  const urgent = (title: string, facts = "") => guessUrgent(guessTopic(title, facts), title, facts);
  it("tells a danger from a nuisance", () => {
    for (const x of ["Brak światła w piwnicy", "Odpady w piwnicy", "Szybka naprawa domofonu", "Letnia woda, 35 stopni w kranie"]) expect([x, urgent(x)]).toEqual([x, false]);
    for (const x of ["Iskrzy gniazdko", "Światło na klatce iskrzy", "Czuć gaz w piwnicy", "Tynk odpada z balkonu", "Tynk spadł na chodnik", "Rozbita szyba na placu zabaw", "Na trawniku stłuczone szkło"]) expect([x, urgent(x)]).toEqual([x, true]);
    expect(urgent("Zimne grzejniki", "W mieszkaniu jest 15 stopni")).toBe(true);
    expect(urgent("Zimne grzejniki", "W mieszkaniu jest 20°C")).toBe(false);
  });

  it("asks only for the side of the topic I wrote about", () => {
    const heating = topicByKey("heating")!;
    expect(demandsFor(heating, "Zimne grzejniki").join()).not.toContain("wod");
    expect(demandsFor(heating, "Brak ciepłej wody").join()).not.toContain("ogrzewania");
    expect(demandsFor(heating, "Zimne grzejniki i brak ciepłej wody")).toBe(heating.demands);
    expect(demandsFor(topicByKey("leak")!, "Przeciek")).toBe(topicByKey("leak")!.demands);
  });
});

describe("inbox", () => {
  withTempDataDir();
  it("keeps the sentence typed together with a dropped e-mail", async () => {
    const eml = new TextEncoder().encode("Subject: Szlaban\r\nFrom: a@b.pl\r\nTo: c@d.pl\r\nDate: Thu, 01 Oct 2026 10:00:00 +0200\r\n\r\nTresc");
    const [item] = await takeDropped([{ name: "a.eml", data: eml }], "Odpowiedź po trzech tygodniach");
    expect(item).toMatchObject({ subject: "Szlaban", note: "Odpowiedź po trzech tygodniach" });
    const both = await takeDropped([{ name: "a.eml", data: eml }, { name: "b.txt", data: new TextEncoder().encode("Opis") }], "Zdjęcie kałuży");
    expect(both.map((x) => x.note)).toEqual([undefined, "Opis\nZdjęcie kałuży"]);
  });
});
