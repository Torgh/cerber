import fs from "node:fs";
import path from "node:path";
import { strToU8, unzipSync, zipSync } from "fflate";
import { describe, expect, it } from "vitest";
import { POST as action } from "@/app/api/action/route";
import { GET as download, POST as restore } from "@/app/api/backup/route";
import { GET as copies, POST as restoreDaily } from "@/app/api/backup/daily/route";
import { addDemo, removeDemo } from "../demo";
import * as ops from "../ops";
import { withTempDataDir } from "../testUtils";
import { emptyDb, type Db } from "../types";
import { parseData } from "./backup";
import { mutate, readDb } from "./db";
import { filePath, storeFile } from "./files";
import { routine } from "./routine";

const dir = withTempDataDir();
const URL_ = "http://127.0.0.1:3200/api/x";
const post = (body: unknown) => new Request(URL_, { method: "POST", headers: { "Content-Type": "application/json", Origin: "http://127.0.0.1:3200" }, body: JSON.stringify(body) });
const run = async (op: string, args: object) => {
  const res = await action(post({ op, args }));
  expect(res.status).toBe(200);
  return (await res.json()).result;
};
const zipForm = (data: Uint8Array) => {
  const f = new FormData();
  f.set("file", new File([Buffer.from(data)], "kopia.zip"));
  return new Request(URL_, { method: "POST", headers: { Origin: "http://127.0.0.1:3200" }, body: f });
};

async function seed() {
  const scan = await storeFile("skan.pdf.txt", strToU8("treść skanu"));
  await mutate((db) => {
    const c = ops.createCase(db, { title: "Domofon", category: "defect" });
    ops.addEvent(db, c.id, { date: "2026-10-01", kind: "submitted", files: [scan], replyDeadline: { days: 14, basis: "manual" } });
  });
  return scan;
}

describe("trash", () => {
  it("gives a deleted case back with its links, files and number", async () => {
    const scan = await seed();
    await mutate((db) => {
      const o = ops.createCase(db, { title: "Dokumenty", category: "documents" });
      ops.linkCases(db, 1, o.id);
      ops.addDraft(db, o.id, "Pismo", "x", { also: [1] });
    });
    await run("deleteCase", { caseId: 1 });
    let db = await readDb();
    expect(db.cases.map((c) => [c.id, c.related, c.drafts[0].also])).toEqual([[2, undefined, undefined]]);
    expect(fs.existsSync(filePath(scan))).toBe(true);
    await run("restoreTrash", { id: db.trash[0].id });
    db = await readDb();
    expect(db.trash).toEqual([]);
    expect(db.cases.find((c) => c.id === 1)).toMatchObject({ title: "Domofon", related: [2], events: [{ files: [{ id: scan.id }] }] });
    expect(db.cases.find((c) => c.id === 2)).toMatchObject({ related: [1], drafts: [{ also: [1] }] });
  });

  it("gives an event back with its deadline, the deadline it met and the letter it was sent from", () => {
    const db = emptyDb();
    const c = ops.createCase(db, { title: "Domofon", category: "defect" });
    const draft = ops.addDraft(db, c.id, "Zgłoszenie", "x");
    const { event: sent } = ops.sendDraft(db, c.id, draft.id, { date: "2026-10-01", replyDeadline: { days: 14, basis: "manual" } });
    const { event: reply } = ops.addEvent(db, c.id, { date: "2026-10-10", kind: "response" });
    const before = structuredClone({ e: c.events, d: c.deadlines, p: c.drafts });
    for (const e of [sent, reply]) {
      ops.deleteEvent(db, c.id, e.id);
      expect(c.events).toHaveLength(1);
      ops.restoreTrash(db, db.trash[0].id);
      expect({ e: c.events, d: c.deadlines, p: c.drafts }).toEqual(before);
    }
  });

  it("gives back a draft, a file in every copy of the letter, and a thing from the inbox", () => {
    const db = emptyDb();
    const f = { id: "plik123456", name: "a.pdf", mime: "application/pdf", size: 1 };
    const a = ops.createCase(db, { title: "A", category: "defect" });
    const b = ops.createCase(db, { title: "B", category: "defect" });
    const { event } = ops.addEvent(db, a.id, { date: "2026-10-10", kind: "response", files: [f] });
    const { event: copy } = ops.shareEvent(db, a.id, event.id, b.id);
    ops.removeFile(db, b.id, copy.id, f.id);
    expect(ops.unreferenced(db, [f])).toEqual([]);
    ops.restoreTrash(db, db.trash[0].id);
    expect([event.files, copy.files]).toEqual([[f], [f]]);

    const d = ops.addDraft(db, a.id, "Pismo", "x");
    ops.deleteDraft(db, a.id, d.id);
    ops.restoreTrash(db, db.trash[0].id);
    expect(a.drafts).toEqual([d]);

    const item = ops.addInbox(db, { via: "drop", kind: "photo", note: "Kałuża", files: [] });
    ops.deleteInbox(db, item.id);
    expect(db.trash[0].label).toBe("Ze skrzynki: Kałuża");
    ops.restoreTrash(db, db.trash[0].id);
    expect(db.inbox).toEqual([item]);
    ops.fileInbox(db, item.id, a.id, { date: "2026-10-10", kind: "note" });
    expect(db.trash).toEqual([]);
  });

  it("says what has to come back first", () => {
    const db = emptyDb();
    const f = { id: "plik123456", name: "a.pdf", mime: "application/pdf", size: 1 };
    const c = ops.createCase(db, { title: "A", category: "defect" });
    const { event } = ops.addEvent(db, c.id, { date: "2026-10-10", kind: "response", files: [f] });
    ops.removeFile(db, c.id, event.id, f.id);
    ops.deleteEvent(db, c.id, event.id);
    const [file, ev] = db.trash.map((x) => x.id);
    expect(() => ops.restoreTrash(db, file)).toThrow(/przywróć zdarzenie/);
    ops.deleteCase(db, c.id);
    expect(() => ops.restoreTrash(db, ev)).toThrow(/przywróć sprawę/);
    expect(() => ops.restoreTrash(db, "nie-ma")).toThrow(/koszu/);
  });

  it("frees the files when it is emptied or after a month, and the demo leaves nothing there", async () => {
    const scan = await seed();
    await run("deleteCase", { caseId: 1 });
    await routine();
    expect(fs.existsSync(filePath(scan))).toBe(true);
    await mutate((db) => {
      db.trash[0].at = new Date(Date.now() - 31 * 86_400_000).toISOString();
    });
    await routine();
    expect((await readDb()).trash).toEqual([]);
    expect(fs.existsSync(filePath(scan))).toBe(false);

    const again = await seed();
    await run("deleteCase", { caseId: (await readDb()).cases[0].id });
    await run("emptyTrash", {});
    expect(fs.existsSync(filePath(again))).toBe(false);

    const db = emptyDb();
    addDemo(db, "2026-10-20");
    const mine = ops.createCase(db, { title: "Moja", category: "other" });
    ops.deleteCase(db, db.cases[0].id);
    ops.deleteCase(db, mine.id);
    removeDemo(db);
    expect(db.trash.map((x) => x.case?.title)).toEqual(["Moja"]);
    expect(ops.createCase(db, { title: "Nowa", category: "other" }).id).toBeGreaterThan(mine.id);
  });
});

describe("backup", () => {
  it("holds the data and the scans, and brings both back", async () => {
    const scan = await seed();
    const res = await download();
    expect(res.headers.get("Content-Disposition")).toMatch(/cerber-kopia-.*\.zip/);
    const zip = new Uint8Array(await res.arrayBuffer());
    expect(Object.keys(unzipSync(zip)).sort()).toEqual(["cerber.json", `files/${path.basename(filePath(scan))}`]);

    fs.rmSync(path.join(dir(), "files"), { recursive: true });
    await mutate((db) => ops.updateCase(db, 1, { title: "Zmieniona" }));
    const back = await (await restore(zipForm(zip))).json();
    expect(back).toMatchObject({ cases: 1, missing: 0 });
    expect((await readDb()).cases[0].title).toBe("Domofon");
    expect(fs.readFileSync(filePath(scan), "utf8")).toBe("treść skanu");

    // The state from before is one of the copies.
    const list = (await (await copies()).json()).copies as { name: string }[];
    expect(list.some((x) => x.name === back.kept)).toBe(true);
    expect((await restoreDaily(post({ name: back.kept }))).status).toBe(200);
    expect((await readDb()).cases[0].title).toBe("Zmieniona");
    expect((await restoreDaily(post({ name: "../cerber.json" }))).status).toBe(404);
  });

  it("refuses anything else and leaves the data alone", async () => {
    await seed();
    const wrong = [strToU8("to nie zip"), zipSync({ "a.txt": strToU8("x") }), zipSync({ "cerber.json": strToU8("{") }), zipSync({ "cerber.json": strToU8('{"cases":[]}') })];
    for (const z of wrong) expect((await restore(zipForm(z))).status).toBe(400);
    expect((await readDb()).cases).toHaveLength(1);
    const text = (x: unknown) => JSON.stringify(x);
    const db = await readDb();
    expect(() => parseData(text({ ...db, version: 99 }))).toThrow(/nowszej wersji/);
    expect(() => parseData(text({ ...db, rules: "x" }))).toThrow(/rules/);
    expect(() => parseData(text({ ...db, cases: [{ id: 1 }] }))).toThrow(/sprawa/);
    const evil = structuredClone(db) as Db;
    evil.cases[0].events[0].files[0].id = "../../x";
    expect(() => parseData(text(evil))).toThrow(/plików/);
    const html = structuredClone(db) as Db;
    Object.assign(html.cases[0].events[0].files[0], { name: "x.html", mime: "text/html" });
    expect(parseData(text(html)).cases[0].events[0].files[0].mime).toBe("application/octet-stream");
  });

  it("counts scans that are nowhere to be found", async () => {
    const scan = await seed();
    const { "cerber.json": data } = unzipSync(new Uint8Array(await (await download()).arrayBuffer()));
    fs.rmSync(filePath(scan));
    expect(await (await restore(zipForm(zipSync({ "cerber.json": data, "files/../../zly.txt": strToU8("x") })))).json()).toMatchObject({ missing: 1 });
    expect(fs.readdirSync(dir()).sort()).not.toContain("zly.txt");
  });
});
