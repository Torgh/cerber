import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { GET, POST } from "@/app/api/reminders/route";
import { addDays, today } from "./dates";
import { addDemo } from "./demo";
import { firstLetter } from "./letters";
import { nextStep } from "./nextStep";
import * as ops from "./ops";
import { emptyFields } from "./presend";
import { reminder } from "./remind";
import { findBun, registerScript, reminderState, setReminder, taskCommand } from "./server/schedule";
import { caseStatus } from "./status";
import { withTempDataDir } from "./testUtils";
import { emptyDb, type Addressee, type Db } from "./types";

const letter = (db: Db, addressee: Addressee = "board") => {
  const l = firstLetter(db, { title: "Domofon", category: "defect", addressee, facts: "Nie działa.", demands: ["naprawę"], support: [] });
  return ops.startCase(db, { title: "Domofon", category: "defect", draft: l });
};

describe("data filled in after the letter", () => {
  it("goes into the blanks of drafts that are not sent", () => {
    const db = emptyDb();
    const { draft } = letter(db);
    const { case: c2, draft: sent } = letter(db);
    ops.sendDraft(db, c2.id, sent.id, { date: "2026-10-01" });
    ops.updateDraft(db, 1, draft.id, { body: draft.body.replace("Nie działa.", "Nie działa od maja.") });
    ops.saveCoop(db, { name: "SM $& Testowa", address: "ul. Prosta 1", city: "Miasto", adminAddress: "ul. Krzywa 2" });
    expect(emptyFields(draft.body)).toEqual(["[imię i nazwisko]", "[adres i kontakt]", "[podpis]"].filter((x) => draft.body.includes(x)));
    const p = ops.savePerson(db, { name: "Jan Testowy", role: "member", address: "ul. Prosta 2/3" });
    expect(emptyFields(draft.body)).toEqual([]);
    expect(draft.body).toContain("Nie działa od maja.");
    expect(draft.body).toContain("SM $& Testowa\nul. Prosta 1");
    expect(draft.senderId).toBe(p.id);
    expect(sent.body).toContain("[nazwa spółdzielni]");
  });

  it("uses the administration's address for a letter to it, and does not guess between two people", () => {
    const db = emptyDb();
    const { draft } = letter(db, "admin");
    ops.saveCoop(db, { name: "SM", address: "ul. Prosta 1", adminAddress: "ul. Krzywa 2" });
    expect(draft.body).toContain("ul. Krzywa 2");
    db.people.push({ id: "a", name: "Anna", role: "member" }, { id: "b", name: "Jan", role: "member" });
    ops.savePerson(db, { id: "a", address: "ul. Prosta 2" });
    expect(draft.body).toContain("[imię i nazwisko]");
    ops.updateDraft(db, 1, draft.id, { senderId: "b" });
    ops.savePerson(db, { id: "b", address: "ul. Prosta 3" });
    expect(draft.body).toContain("ul. Prosta 3");
  });
});

describe("what would be forgotten", () => {
  it("a case written down and never sent asks for a letter after a week", () => {
    const db = emptyDb();
    const c = ops.createCase(db, { title: "Domofon", category: "defect" });
    c.createdAt = "2026-10-01T10:00:00Z";
    expect(caseStatus(c, "2026-10-07").flags).toEqual([]);
    const st = caseStatus(c, "2026-10-08");
    expect(st).toMatchObject({ flags: ["stalled"], idleDays: 7 });
    expect(nextStep(c, st)).toMatchObject({ kicker: "Niezłożone od 7 dni", title: "Złóż pismo" });
    ops.addEvent(db, c.id, { date: "2026-10-06", kind: "call" });
    expect(caseStatus(c, "2026-10-08").flags).toEqual([]);
  });

  it("the reminder names what waits in the inbox", () => {
    const db = emptyDb();
    expect(reminder(db, today())).toBeNull();
    ops.addInbox(db, { via: "drop", kind: "photo", note: "Kałuża w piwnicy", files: [] });
    expect(reminder(db, today())).toMatchObject({ title: "Cerber: 1 rzecz w skrzynce do przypisania", lines: ["Skrzynka: Kałuża w piwnicy"] });
    addDemo(db, today());
    const c = ops.createCase(db, { title: "Domofon", category: "defect" });
    ops.addEvent(db, c.id, { date: addDays(today(), -3), kind: "submitted" });
    const r = reminder(db, today())!;
    expect(r.title).toBe("Cerber: 1 sprawa czeka na działanie, 1 rzecz w skrzynce");
    expect(r.lines).toHaveLength(2);
  });
});

describe("the daily reminder in the Task Scheduler", () => {
  const dir = withTempDataDir();
  const fake = (answer: string) => {
    const ran: string[] = [];
    return { ran, shell: async (s: string) => (ran.push(s), s.startsWith("$t =") ? answer : "") };
  };
  it("runs the script with the same data, whatever the folder is called", () => {
    const cmd = taskCommand({ bun: "C:\\b\\bun.exe", root: "D:\\Jan's ’x", data: "D:\\dane", inbox: "D:\\tel" });
    expect(cmd).toContain("Set-Location -LiteralPath 'D:\\Jan''s ’’x'");
    expect(cmd).toContain("$env:CERBER_DATA_DIR = 'D:\\dane'");
    expect(cmd).toContain("$env:CERBER_INBOX_DIR = 'D:\\tel'");
    const encoded = /EncodedCommand (\S+)'/.exec(registerScript("09:00", cmd))![1];
    expect(Buffer.from(encoded, "base64").toString("utf16le")).toBe(cmd);
  });

  it("is turned on, read and turned off", async () => {
    const on = fake("08:30");
    expect(await setReminder("08:30", { ...on, platform: "win32", bun: "bun.exe" })).toEqual({ supported: true, enabled: true, time: "08:30" });
    expect(on.ran[0]).toContain("-Daily -At '08:30'");
    const off = fake("");
    expect(await setReminder(null, { ...off, platform: "win32" })).toEqual({ supported: true, enabled: false });
    expect(off.ran[0]).toContain("Unregister-ScheduledTask");
    expect(dir).toBeDefined();
  });

  it("refuses a wrong hour, a missing Bun and another system", async () => {
    const x = fake("");
    await expect(setReminder("9'; Remove-Item", { ...x, platform: "win32", bun: "b" })).rejects.toThrow(/godzinę/);
    await expect(setReminder("25:00", { ...x, platform: "win32", bun: "b" })).rejects.toThrow(/godzinę/);
    await expect(setReminder("09:00", { ...x, platform: "linux" })).rejects.toThrow(/tylko w Windows/);
    expect(x.ran).toEqual([]);
    expect(await reminderState({ platform: "linux" })).toEqual({ supported: false, enabled: false });
    await expect(setReminder("09:00", { shell: async () => Promise.reject(new Error("x")), platform: "win32", bun: "b" })).rejects.toThrow(/Harmonogramu/);
    expect(findBun({ PATH: join("nie", "ma") }) ?? "bun.exe").toMatch(/bun\.exe$/);
  });

  it("answers through the API", async () => {
    expect((await GET()).status).toBe(200);
    const res = await POST(new Request("http://127.0.0.1:3200/api/reminders", { method: "POST", headers: { Origin: "http://127.0.0.1:3200" }, body: JSON.stringify({ time: "rano" }) }));
    expect(res.status).toBe(400);
    const evil = await POST(new Request("http://127.0.0.1:3200/api/reminders", { method: "POST", headers: { Origin: "http://evil.example" }, body: JSON.stringify({ time: "09:00" }) }));
    expect(evil.status).toBe(403);
  });
});
