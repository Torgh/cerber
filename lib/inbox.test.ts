import { describe, expect, it } from "vitest";
import { inboxEvent, inboxMatches, inboxTitle, letterDateIn, referenceIn } from "./inbox";
import * as ops from "./ops";
import { emptyDb, type InboxItem } from "./types";

const item = (x: Partial<InboxItem>): InboxItem => ({ id: "x", at: "2026-10-20T10:00:00Z", via: "drop", kind: "mail", files: [], ...x });

function base() {
  const db = emptyDb();
  ops.saveCoop(db, { name: "SM Testowa", email: "biuro@sm.example.org" });
  ops.createCase(db, { title: "Przeciek w łazience", category: "defect" });
  ops.createCase(db, { title: "Winda staje między piętrami", category: "defect" });
  ops.addEvent(db, 2, { date: "2026-10-01", kind: "submitted", reference: "TE/0412/2026", replyDeadline: null });
  return db;
}

describe("reading a letter", () => {
  it("finds the date it bears", () => {
    expect(letterDateIn("Miasto, dnia 11 września 2026 r.\nDotyczy pisma z 1.08.2026")).toBe("2026-09-11");
    expect(letterDateIn("Miasto, 05.10.2026 r.")).toBe("2026-10-05");
    expect(letterDateIn("Miasto, 31.02.2026 r.")).toBeUndefined();
    expect(letterDateIn("12 osób 2026")).toBeUndefined();
  });

  it("takes a reference number only when it is labelled", () => {
    expect(referenceIn("L.dz. TE/0412/2026.\nSzanowny Panie")).toBe("TE/0412/2026");
    expect(referenceIn("Znak sprawy: OS-4653/AG")).toBe("OS-4653/AG");
    expect(referenceIn("Sygn. akt")).toBeUndefined();
    expect(referenceIn("ul. Prosta 12/3")).toBeUndefined();
  });
});

describe("matching the case", () => {
  it("prefers the reference number, then the subject, then words", () => {
    const db = base();
    expect(inboxMatches(db, item({ subject: "Przeciek w łazience", text: "dotyczy te / 0412/2026" })).map((m) => m.caseId)).toEqual([2, 1]);
    expect(inboxMatches(db, item({ subject: "Odp.: RE: Przeciek w łazience" }))[0]).toMatchObject({ caseId: 1, why: "ten sam temat wiadomości" });
    expect(inboxMatches(db, item({ kind: "photo", note: "znowu przeciek nad wanną w łazience" }))[0]).toMatchObject({ caseId: 1, why: "podobne słowa" });
    expect(inboxMatches(db, item({ subject: "Zebranie mieszkańców" }))).toEqual([]);
  });
});

describe("what it would be on the timeline", () => {
  it("tells the cooperative's reply from the user's own letter", () => {
    const db = base();
    expect(inboxEvent(db, item({ fromEmail: "jan@sm.example.org", date: "2026-10-17", letterDate: "2026-10-11", reference: "ZA/9/2026", subject: "Odp: Winda" }), "2026-10-20")).toEqual({
      kind: "response",
      date: "2026-10-17",
      letterDate: "2026-10-11",
      reference: "ZA/9/2026",
      title: "Winda",
      method: "email",
    });
    expect(inboxEvent(db, item({ fromEmail: "ja@example.net", toEmails: ["biuro@sm.example.org"], date: "2026-10-17" }), "2026-10-20").kind).toBe("letter");
  });

  it("does not give a reply the number of the user's own letter", () => {
    expect(inboxEvent(base(), item({ reference: "TE/0412/2026" }), "2026-10-20")).toMatchObject({ reference: undefined, date: "2026-10-20" });
  });

  it("names an item in the list", () => {
    expect(inboxTitle(item({ note: "Kałuża\nw piwnicy" }))).toBe("Kałuża");
    expect(inboxTitle(item({ files: [{ id: "a", name: "IMG_1.jpg", size: 1, mime: "image/jpeg" }] as InboxItem["files"] }))).toBe("IMG_1.jpg");
    expect(inboxTitle(item({}))).toBe("Bez tytułu");
  });
});
