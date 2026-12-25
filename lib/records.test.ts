import { describe, expect, it } from "vitest";
import { POST as action } from "@/app/api/action/route";
import { GET as getFile } from "@/app/api/files/[id]/route";
import { POST as upload } from "@/app/api/upload/route";
import { addDays, today } from "./dates";
import { caseText } from "./format";
import { replyLetter } from "./letters";
import * as ops from "./ops";
import { packagePlan } from "./package";
import { claimTotal, money, parseMoney, SUIT_SOURCE } from "./records";
import { chronology, reportHtml } from "./report";
import { caseMatches } from "./search";
import { readDb } from "./server/db";
import { withTempDataDir } from "./testUtils";
import { guessTopic, topicBasis, topicByKey } from "./topics";
import { emptyDb } from "./types";

const start = (title = "Zalana łazienka") => {
  const db = emptyDb();
  return { db, c: ops.createCase(db, { title, category: "defect" }) };
};
const receipt = { id: "rachunek01", name: "faktura.pdf", mime: "application/pdf", size: 1 };

describe("a phone call", () => {
  it("is one entry, and its dated promise a deadline that goes with it", () => {
    const { db, c } = start();
    const { event, deadline } = ops.noteCall(db, c.id, { date: "2026-10-05", who: "Administracja", text: "Zgłoszenie przyjęte.", promise: "hydraulik sprawdzi pion", due: "2026-10-09" });
    expect(event).toMatchObject({ kind: "call", title: "Telefon: Administracja" });
    expect(event.description).toContain("Obietnica: hydraulik sprawdzi pion, do 09 paź 2026.");
    expect(deadline).toMatchObject({ party: "coop", type: "task", due: "2026-10-09", source: "telefon z 05 paź 2026, Administracja" });
    ops.deleteEvent(db, c.id, event.id);
    expect(c.deadlines).toEqual([]);
  });

  it("has no deadline without a date, and says what is missing", () => {
    const { db, c } = start();
    expect(ops.noteCall(db, c.id, { date: "2026-10-05", text: "", promise: "oddzwonią" }).deadline).toBeUndefined();
    expect(() => ops.noteCall(db, c.id, { date: "2026-10-05", text: " " })).toThrow(/co ustalono/);
    expect(() => ops.noteCall(db, c.id, { date: "2026-10-05", text: "x", due: "2026-10-09" })).toThrow(/co obiecano/);
    expect(c.events).toHaveLength(1);
  });
});

describe("observations", () => {
  it("make a table for the complaint, in order", () => {
    const { db, c } = start("Zimno");
    ops.addObservation(db, c.id, { date: "2026-10-06", time: "07:00", what: "Temperatura", value: "15,5 °C" });
    ops.addObservation(db, c.id, { date: "2026-10-05", what: "Temperatura", value: "16 °C", note: "termometr <pokojowy>" });
    const text = chronology(c, db, today()).map((x) => x.text).join("\n");
    expect(text.indexOf("16 °C")).toBeLessThan(text.indexOf("15,5 °C"));
    expect(reportHtml(c, db, today())).toContain("termometr &lt;pokojowy&gt;");
    expect(caseText(c, today(), db)).toContain("- 2026-10-06 07:00 Temperatura: 15,5 °C");
    expect(caseMatches(c, "pokojowy")).toBe(true);
    ops.deleteObservation(db, c.id, c.observations![0].id);
    expect(c.observations).toHaveLength(1);
    ops.restoreTrash(db, db.trash[0].id);
    expect(c.observations).toHaveLength(2);
  });

  it("must have happened", () => {
    const { db, c } = start();
    expect(() => ops.addObservation(db, c.id, { date: addDays(today(), 1), what: "Hałas" })).toThrow(/nie nadeszła/);
    expect(() => ops.addObservation(db, c.id, { date: "2026-10-05", time: "25:00", what: "Hałas" })).toThrow(/godzinę/);
    expect(() => ops.addObservation(db, c.id, { date: "2026-10-05", what: " " })).toThrow(/zaobserwowano/);
    expect(() => ops.deleteObservation(db, c.id, "x")).toThrow(/obserwacji/);
  });
});

describe("money", () => {
  it("is read and written the Polish way", () => {
    expect([money(123456789), money(5), money(-8000)]).toEqual(["1 234 567,89 zł", "0,05 zł", "-80,00 zł"]);
    expect(["1 234,50", "80 zł", "19.9", "0,1", "abc", "1,234", "-5", ""].map(parseMoney)).toEqual([123450, 8000, 1990, 10, undefined, undefined, undefined, undefined]);
  });

  it("adds up to a demand for payment with the receipts", () => {
    const { db, c } = start();
    expect(replyLetter(db, c, today(), { variant: "claim" }).body).toContain("Do zapłaty pozostaje [kwota].");
    ops.addCost(db, c.id, { date: "2026-10-05", kind: "damage", label: "Malowanie sufitu", amount: 85000, file: receipt });
    ops.addCost(db, c.id, { date: "2026-10-06", kind: "cost", label: "Osuszacz", amount: 12050 });
    ops.addCost(db, c.id, { date: "2026-10-20", kind: "paid", label: "Zwrot za osuszacz", amount: 12050 });
    expect(claimTotal(c)).toBe(85000);
    const { title, body, ...meta } = replyLetter(db, c, today(), { variant: "claim", days: 14 });
    expect(body).toContain("- 05 paź 2026, Malowanie sufitu: 850,00 zł");
    expect(body).toContain("Dotychczas zwrócono:\n- 20 paź 2026, Zwrot za osuszacz: 120,50 zł");
    expect(body).toContain("zapłatę 850,00 zł w terminie 14 dni od otrzymania tego pisma na rachunek [numer rachunku]");
    const draft = ops.addDraft(db, c.id, title, body, meta);
    expect(draft).toMatchObject({ claim: true, replyDays: 14, files: [receipt] });
    expect(chronology(c, db, today()).map((x) => x.text)).toContain("Do zwrotu: 850,00 zł");
    expect(packagePlan(db, c, ops.addDraft(db, c.id, "Skarga", "x", { kind: "appeal", addressee: "council" })).files).toEqual([receipt]);
  });

  it("refuses what is not an amount and keeps a deleted receipt in the trash", () => {
    const { db, c } = start();
    for (const amount of [0, -5, 1.5, NaN]) expect(() => ops.addCost(db, c.id, { date: "2026-10-05", kind: "cost", label: "x", amount })).toThrow(/kwotę/);
    expect(() => ops.addCost(db, c.id, { date: "2026-10-05", kind: "gift" as "cost", label: "x", amount: 1 })).toThrow(/rodzaj/);
    const x = ops.addCost(db, c.id, { date: "2026-10-05", kind: "cost", label: "Klej", amount: 100, file: receipt });
    ops.deleteCost(db, c.id, x.id);
    expect(ops.unreferenced(db, [receipt])).toEqual([]);
    ops.restoreTrash(db, db.trash[0].id);
    expect(c.costs).toEqual([x]);
    expect(() => ops.deleteCost(db, c.id, "x")).toThrow(/kwoty/);
  });
});

describe("suing over a resolution", () => {
  const add = (x: ops.SuitInput) => {
    const { db, c } = start("Uchwała");
    return ops.addSuitDeadline(db, c.id, x);
  };
  it("counts six weeks and stays on the weekend, to be safe", () => {
    // 42 days from Saturday, 5 September 2026 is Saturday, 17 October.
    expect(add({ meeting: "2026-09-05", from: "meeting" })).toMatchObject({ party: "me", due: "2026-10-17", basis: "law", source: SUIT_SOURCE });
    expect(add({ meeting: "2026-09-05", from: "notice", date: "2026-09-20" }).due).toBe("2026-11-01");
  });

  it("ends within a year of the meeting for someone who learned of it late", () => {
    expect(add({ meeting: "2025-09-05", from: "learned", date: "2025-10-01" }).due).toBe("2025-11-12");
    expect(add({ meeting: "2025-09-05", from: "learned", date: "2026-08-20" }).due).toBe("2026-09-04");
  });

  it("needs real dates and is set once", () => {
    expect(() => add({ meeting: addDays(today(), 3), from: "meeting" })).toThrow(/nie nadeszła/);
    expect(() => add({ meeting: "2026-09-05", from: "learned" })).toThrow(/dowiedziałeś/);
    expect(() => add({ meeting: "2026-09-05", from: "notice" })).toThrow(/zawiadomienia/);
    expect(() => add({ meeting: "2026-09-05", from: "notice", date: "2026-09-01" })).toThrow(/wcześniejsza/);
    const { db, c } = start();
    ops.addSuitDeadline(db, c.id, { meeting: "2026-09-05", from: "meeting" });
    expect(() => ops.addSuitDeadline(db, c.id, { meeting: "2026-09-05", from: "meeting" })).toThrow(/już w sprawie/);
  });
});

describe("the new topics", () => {
  it("are recognised without taking over the old ones", () => {
    const of = (t: string) => guessTopic(t).key;
    expect(["Brak podjazdu dla wózka przy klatce", "Pochylnia dla niepełnosprawnych", "Zaskarżenie uchwały walnego zgromadzenia", "Uchylenie uchwały"].map(of)).toEqual(["accessibility", "accessibility", "resolution", "resolution"]);
    expect(["Kopie uchwał i protokołów", "Winda stoi od tygodnia", "Pęknięte schody na klatce", "Podwyżka czynszu uchwałą zarządu"].map(of)).toEqual(["documents", "equipment", "structure", "fees"]);
    expect(topicByKey("accessibility")!.note).toContain("podmioty publiczne");
    expect(topicBasis(topicByKey("resolution")!, []).missing).toEqual(["usm", "ps"]);
  });
});

describe("through the API", () => {
  withTempDataDir();
  const O = "http://127.0.0.1:3200";
  const run = (op: string, args: object) => action(new Request(`${O}/api/action`, { method: "POST", headers: { Origin: O }, body: JSON.stringify({ op, args }) }));
  it("saves a call, an observation, a receipt and the time to sue", async () => {
    await run("createCase", { title: "Uchwała", category: "membership", topic: "resolution" });
    expect((await run("noteCall", { caseId: 1, call: { date: "2026-10-05", text: "Będzie odpowiedź." } })).status).toBe(200);
    expect((await run("addObservation", { caseId: 1, observation: { date: "2026-10-05", what: "Hałas" } })).status).toBe(200);
    expect((await run("addSuitDeadline", { caseId: 1, suit: { meeting: "2026-09-05", from: "meeting" } })).status).toBe(200);
    const send = (files: File[]) => {
      const f = new FormData();
      f.set("op", "addCost");
      f.set("args", JSON.stringify({ caseId: 1, cost: { date: "2026-10-05", kind: "cost", label: "Opłata", amount: 3000 } }));
      for (const x of files) f.append("files", x);
      return upload(new Request(`${O}/api/upload`, { method: "POST", headers: { Origin: O }, body: f }));
    };
    const bill = new File(["paragon"], "paragon.txt", { type: "text/plain" });
    expect((await send([bill, bill])).status).toBe(400);
    expect((await send([bill])).status).toBe(200);
    const c = (await readDb()).cases[0];
    const id = c.costs![0].file!.id;
    expect(await (await getFile(new Request(O), { params: Promise.resolve({ id }) })).text()).toBe("paragon");
    expect((await run("deleteObservation", { caseId: 1, id: c.observations![0].id })).status).toBe(200);
    expect((await run("deleteCost", { caseId: 1, id: c.costs![0].id })).status).toBe(200);
    expect((await readDb()).cases[0]).toMatchObject({ observations: [], costs: [] });
  });
});
