/** The inbox end to end: files in, a proposal, and the timeline only after the user's decision. */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import * as ops from "@/lib/ops";
import { mutate, readDb } from "@/lib/server/db";
import { readStored } from "@/lib/server/files";
import { scanInboxDir, TAKEN } from "@/lib/server/inbox";
import { samplePdf, withTempDataDir } from "@/lib/testUtils";
import { POST as act } from "./action/route";
import { GET as file } from "./files/[id]/route";
import { POST as inbox } from "./inbox/route";
import { POST as routine } from "./routine/route";
import { POST as upload } from "./upload/route";

withTempDataDir();
const ORIGIN = "http://127.0.0.1:3200";
const headers = { Origin: ORIGIN };
const EML = "From: Biuro <biuro@sm.example.org>\r\nTo: jan@example.net\r\nSubject: Odp: Winda\r\nDate: Fri, 16 Oct 2026 23:30:00 +0000\r\n\r\nL.dz. TE/77/2026\r\nNaprawimy.\r\n";

const drop = async (files: File[], note = "") => {
  const form = new FormData();
  form.set("note", note);
  for (const f of files) form.append("files", f);
  return inbox(new Request(`${ORIGIN}/api/inbox`, { method: "POST", headers, body: form }));
};
const send = (op: string, args: unknown) => {
  const form = new FormData();
  form.set("op", op);
  form.set("args", JSON.stringify(args));
  return upload(new Request(`${ORIGIN}/api/upload`, { method: "POST", headers, body: form }));
};
const show = (id: string) => file(new Request(`${ORIGIN}/api/files/${id}`), { params: Promise.resolve({ id }) });
const remove = (id: string) => act(new Request(`${ORIGIN}/api/action`, { method: "POST", headers, body: JSON.stringify({ op: "deleteInbox", args: { id } }) }));

describe("dropped files", () => {
  it("reads an e-mail, keeps it, and files it in a case with its file", async () => {
    await mutate((db) => ops.createCase(db, { title: "Winda", category: "defect" }));
    expect((await drop([new File([EML], "odp.eml"), new File(["x"], "a.jpg"), new File(["y"], "b.jpg")], "Kałuża w piwnicy")).status).toBe(200);
    const [mail, photos] = (await readDb()).inbox;
    expect(mail).toMatchObject({ kind: "mail", subject: "Odp: Winda", fromEmail: "biuro@sm.example.org", date: "2026-10-17", reference: "TE/77/2026" });
    expect(photos).toMatchObject({ kind: "photo", note: "Kałuża w piwnicy" });
    expect(photos.files).toHaveLength(2);
    expect((await show(mail.files[0].id)).status).toBe(200);

    expect((await send("addEvent", { caseId: 1, inboxId: mail.id, event: { date: "2026-10-17", kind: "response" } })).status).toBe(200);
    expect((await send("startCase", { inboxId: photos.id, title: "Kałuża", category: "defect", draft: { title: "Zgłoszenie", body: "Treść" } })).status).toBe(200);
    const db = await readDb();
    expect(db.inbox).toEqual([]);
    expect(db.cases[0].events[0].files).toEqual(mail.files);
    expect(db.cases[1].drafts[0].files).toEqual(photos.files);
    expect((await show(mail.files[0].id)).status).toBe(200);
    // Filed already: nothing is added twice.
    expect((await send("addEvent", { caseId: 1, inboxId: mail.id, event: { date: "2026-10-17", kind: "response" } })).status).toBe(404);
    expect((await readDb()).cases[0].events).toHaveLength(1);
  });

  it("takes a sentence alone, refuses nothing at all, and deletes with the files", async () => {
    expect((await drop([])).status).toBe(400);
    expect((await drop([], "Nie świeci lampa")).status).toBe(200);
    await drop([new File([Buffer.from(samplePdf("L.dz. ZA/5/2026"))], "pismo.pdf")]);
    const [, scan] = (await readDb()).inbox;
    expect(scan).toMatchObject({ kind: "scan", reference: "ZA/5/2026" });
    expect((await remove(scan.id)).status).toBe(200);
    expect((await readDb()).trash[0].inbox).toMatchObject({ id: scan.id }); // it can still come back, with its file
    expect((await readStored(scan.files[0])).byteLength).toBeGreaterThan(0);
    expect((await readDb()).inbox).toHaveLength(1);
  });

  it("does not store files when the item cannot be saved", async () => {
    expect((await drop([new File(["x"], "zly.msg")])).status).toBeGreaterThanOrEqual(400);
    expect((await readDb()).inbox).toEqual([]);
  });
});

describe("the watched folder", () => {
  let dir = "";
  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), "cerber-inbox-"));
    vi.stubEnv("CERBER_INBOX_DIR", dir);
  });
  afterEach(() => {
    vi.unstubAllEnvs();
    fs.rmSync(dir, { recursive: true, force: true });
  });
  const later = () => Date.now() + 60_000;

  it("takes settled files once and moves them aside", async () => {
    fs.writeFileSync(path.join(dir, "IMG_20261020.jpg"), "a");
    fs.writeFileSync(path.join(dir, "IMG_20261020.txt"), "Kałuża przy windzie");
    fs.writeFileSync(path.join(dir, "Rozbita szyba w bramie.jpg"), "b");
    fs.writeFileSync(path.join(dir, "IMG_0002.jpg"), "c");
    fs.writeFileSync(path.join(dir, "odp.eml"), EML);
    fs.writeFileSync(path.join(dir, "program.exe"), "d");
    fs.mkdirSync(path.join(dir, "inne"));
    expect(await scanInboxDir()).toEqual({ taken: 0, failed: [] }); // may still be copying
    expect(await scanInboxDir(later())).toEqual({ taken: 4, failed: [] });
    const { inbox: items } = await readDb();
    expect(items.map((x) => x.note).sort()).toEqual(["Kałuża przy windzie", "Rozbita szyba w bramie", undefined, undefined]);
    expect(items.every((x) => x.via === "folder" && x.files.length === 1)).toBe(true);
    expect(fs.readdirSync(dir).sort()).toEqual(["inne", "program.exe", TAKEN]);
    expect(fs.readdirSync(path.join(dir, TAKEN))).toHaveLength(5);
    expect((await scanInboxDir(later())).taken).toBe(0);

    fs.writeFileSync(path.join(dir, "IMG_0002.jpg"), "new");
    await scanInboxDir(later());
    expect(fs.readdirSync(path.join(dir, TAKEN))).toContain("IMG_0002 (2).jpg");
  });

  it("puts a file it could not read back and says which", async () => {
    fs.writeFileSync(path.join(dir, "zepsuty.msg"), "to nie jest msg");
    expect(await scanInboxDir(later())).toEqual({ taken: 0, failed: ["zepsuty.msg"] });
    expect(fs.existsSync(path.join(dir, "zepsuty.msg"))).toBe(true);
    expect((await readDb()).inbox).toEqual([]);
  });

  it("is off without a folder, also when asked by the page", async () => {
    vi.stubEnv("CERBER_INBOX_DIR", "");
    const res = await routine(new Request(`${ORIGIN}/api/routine`, { method: "POST", headers }));
    expect(await res.json()).toEqual({ taken: 0, failed: [], prepared: [] });
    expect((await routine(new Request(`${ORIGIN}/api/routine`, { method: "POST", headers: { Origin: "https://example.org" } }))).status).toBe(403);
  });

  it("prepares a reminder for a missed deadline in the same round", async () => {
    await mutate((db) => {
      const c = ops.createCase(db, { title: "Winda", category: "defect" });
      ops.addEvent(db, c.id, { date: "2020-01-02", kind: "submitted", replyDeadline: { days: 14, basis: "manual" } });
    });
    const ask = async () => (await routine(new Request(`${ORIGIN}/api/routine`, { method: "POST", headers }))).json();
    expect((await ask()).prepared).toEqual([{ caseId: 1, title: "Ponaglenie: Winda" }]);
    const { updatedAt } = await readDb();
    expect((await ask()).prepared).toEqual([]);
    expect((await readDb()).updatedAt).toBe(updatedAt);
  });
});
