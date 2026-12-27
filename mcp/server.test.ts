/** The MCP server as Claude uses it: a real stdio client against a temporary data folder. */
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { takeDropped } from "../lib/server/inbox";
import { sampleMsg, samplePdf } from "../lib/testUtils";

let dir = "";
let client: Client;

type Out = { isError?: boolean; content: ({ type: "text"; text: string } | { type: "image"; data: string; mimeType: string })[] };

async function call(name: string, args: Record<string, unknown> = {}): Promise<{ text: string; images: number; isError: boolean }> {
  const r = (await client.callTool({ name, arguments: args })) as Out;
  return {
    text: r.content.map((c) => (c.type === "text" ? c.text : "")).join("\n"),
    images: r.content.filter((c) => c.type === "image").length,
    isError: !!r.isError,
  };
}

beforeAll(async () => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), "cerber-mcp-"));
  fs.writeFileSync(path.join(dir, "odpowiedz.pdf"), samplePdf("Spoldzielnia: naprawa do 30.11.2026"));
  client = new Client({ name: "test", version: "1" });
  await client.connect(
    new StdioClientTransport({
      command: "bun",
      args: [path.resolve(__dirname, "server.ts")],
      env: { ...(process.env as Record<string, string>), CERBER_DATA_DIR: path.join(dir, "data") },
    }),
  );
});

afterAll(async () => {
  await client?.close();
  fs.rmSync(dir, { recursive: true, force: true });
});

describe("MCP server", () => {
  it("lists its tools", async () => {
    const { tools } = await client.listTools();
    expect(tools.map((t) => t.name)).toEqual(expect.arrayContaining(["get_overview", "add_event", "read_document", "save_analysis", "import_rules"]));
  });

  it("fits its instructions in what Claude Code reads", () => {
    const text = client.getInstructions()!;
    expect(text.length).toBeLessThan(4096); // the rest would be cut off without a word
    for (const rule of ["Niczego nie wysyłasz", "Nie zgaduj dat", "Nigdy nie zakładaj domyślnego terminu", "tylko przepisy z bazy"]) expect(text).toContain(rule);
  });

  it("says what each tool may do and what its parameters mean", async () => {
    const { tools } = await client.listTools();
    const hints = Object.fromEntries(tools.map((t) => [t.name, t.annotations]));
    expect(hints.get_case).toMatchObject({ readOnlyHint: true, destructiveHint: false });
    expect(hints.get_overview).toMatchObject({ readOnlyHint: false, destructiveHint: false }); // it prepares letters
    expect(hints.update_event).toMatchObject({ readOnlyHint: false, destructiveHint: true });
    expect(hints.import_law).toMatchObject({ openWorldHint: true });

    type Schema = { description?: string; properties?: Record<string, Schema>; items?: Schema; anyOf?: Schema[] };
    const bare = (s: Schema | undefined, at: string): string[] =>
      s ? [...Object.entries(s.properties ?? {}).flatMap(([k, v]) => [...(v.description ? [] : [`${at}.${k}`]), ...bare(v, `${at}.${k}`)]), ...bare(s.items, at), ...(s.anyOf ?? []).flatMap((x) => bare(x, at))] : [];
    expect(tools.flatMap((t) => bare(t.inputSchema as Schema, t.name))).toEqual([]);
  });

  it("runs a case from the letter to the analysed reply", async () => {
    const rules = await call("import_rules", {
      title: "Regulamin usterek",
      kind: "rules",
      text: "§ 1. Ogólne.\n§ 4. Spółdzielnia odpowiada na zgłoszenie w terminie 14 dni.\n" + "Treść. ".repeat(40),
    });
    expect(rules.text).toContain("Wczytano");
    expect((await call("search_rules", { query: "termin odpowiedzi" })).text).toContain("§ 4");
    await call("set_deadline_rule", { category: "defect", days: 14, source: "Regulamin usterek § 4" });

    expect((await call("create_case", { title: "Przeciek", category: "defect" })).text).toContain("#1");
    const sent = await call("add_event", { case_id: 1, date: "2026-10-01", kind: "submitted" });
    expect(sent.text).toContain("Termin odpowiedzi: 15 paź 2026");

    const reply = await call("add_event", { case_id: 1, date: "2026-10-10", kind: "response", files: [path.join(dir, "odpowiedz.pdf")] });
    const eventId = /zdarzenie (\S+) /.exec(reply.text)![1];
    const doc = await call("read_document", { case_id: 1, event_id: eventId });
    expect(doc.text).toContain("naprawa do 30.11.2026");
    expect(doc.images).toBe(1);

    const saved = await call("save_analysis", {
      case_id: 1,
      event_id: eventId,
      summary: "Obiecuje naprawę.",
      commitments: [{ label: "Naprawa pionu", due: "2026-11-30" }],
    });
    expect(saved.text).toContain("Naprawa pionu");
    const overview = await call("get_overview");
    expect(overview.text).toContain("Przeciek");
    expect((await call("get_case", { case_id: 1 })).text).toContain("Analiza: Obiecuje naprawę.");
  });

  it("reads an Outlook e-mail with its attachments, and sends a draft", async () => {
    const mail = path.join(dir, "zgloszenie.msg");
    fs.writeFileSync(
      mail,
      sampleMsg({
        subject: "Wniosek o dokumenty",
        body: "Proszę o kopie uchwał.",
        fromEmail: "ja@example.com",
        date: "2026-08-13T16:47:01Z",
        attachments: [
          { name: "image001.png", data: new Uint8Array(50), contentId: "logo" },
          { name: "pismo.pdf", data: samplePdf("Pismo L.dz. 7415") },
        ],
      }),
    );
    await call("create_case", { title: "Dokumenty", category: "documents" });
    const sent = await call("add_event", { case_id: 2, date: "2026-08-13", kind: "submitted", files: [mail], no_deadline: true });
    const eventId = /zdarzenie (\S+) /.exec(sent.text)![1];
    const doc = await call("read_document", { case_id: 2, event_id: eventId });
    expect(doc.isError).toBe(false);
    expect(doc.text).toContain("Temat: Wniosek o dokumenty");
    expect(doc.text).toContain("Data: 13.08.2026, 18:47:01");
    expect(doc.text).toContain("Proszę o kopie uchwał.");
    expect(doc.text).toContain("Załącznik 2: pismo.pdf");
    expect(doc.text).toContain("Pismo L.dz. 7415");
    expect(doc.text).not.toContain("Załącznik 1:"); // the signature logo is skipped
    expect(doc.images).toBe(1);
    expect((await call("read_scan", { path: mail, pages: [1] })).images).toBe(0);

    const draft = await call("save_draft", { case_id: 2, title: "Ponaglenie", body: "Szanowni Państwo…" });
    const draftId = /\[(\S+)\]/.exec(draft.text)![1];
    expect((await call("get_overview")).text).toContain("✉ Projekty pism do wysłania");
    const done = await call("send_draft", { case_id: 2, draft_id: draftId, date: "2026-11-14", kind: "reminder", reply_deadline: { days: 14, basis: "manual" } });
    expect(done.text).toContain("Termin odpowiedzi: 30 lis 2026");
    expect((await call("get_case", { case_id: 2 })).text).toContain("– wysłany 2026-11-14");
    expect((await call("send_draft", { case_id: 2, draft_id: draftId, date: "2026-11-15" })).isError).toBe(true);
  });

  it("keeps people, links letters, moves promises and reports", async () => {
    const member = await call("save_person", { name: "Anna Nowak", role: "member" });
    const memberId = /\[(\S+)\]/.exec(member.text)![1];
    const proxy = await call("save_person", { name: "Jan Nowak", role: "proxy", proxy_for: memberId, proxy_scope: "sprawy lokalu" });
    const proxyId = /\[(\S+)\]/.exec(proxy.text)![1];
    expect((await call("get_people")).text).toContain("Jan Nowak (pełnomocnik – Anna Nowak, zakres: sprawy lokalu)");

    await call("create_case", { title: "Szlabany", category: "defect" });
    const letter = await call("add_event", { case_id: 3, date: "2026-08-13", kind: "letter", sender_id: proxyId, registered_date: "2026-08-14", reply_deadline: { days: 42, basis: "manual" } });
    const letterId = /zdarzenie (\S+) /.exec(letter.text)![1];
    const shared = await call("share_event", { case_id: 3, event_id: letterId, other_case_id: 2, no_deadline: true });
    expect(shared.text).toContain("Pismo dodane do sprawy #2");
    const reply = await call("add_event", { case_id: 3, date: "2026-09-17", kind: "response", reference: "OS/4491/TM", letter_date: "2026-09-11" });
    const replyId = /zdarzenie (\S+) /.exec(reply.text)![1];
    const first = await call("save_analysis", { case_id: 3, event_id: replyId, summary: "Ankieta.", commitments: [{ label: "Ankieta", due: "2026-12-31" }], formal: { signer: "admin", appeal_instruction: false } });
    expect(first.text).toContain("Nowe terminy: Ankieta");
    const caseText = (await call("get_case", { case_id: 3 })).text;
    const ankieta = /\[(\S+)\] Ankieta/.exec(caseText)![1];
    expect(caseText).toContain("nadawca: Jan Nowak");
    expect(caseText).toContain("spółdzielnia datuje je na 14 sie 2026");
    expect(caseText).toContain("To samo pismo także w: #2");
    expect(caseText).toContain("BEZ pouczenia o odwołaniu");

    const moved = await call("set_deadline", { case_id: 3, deadline_id: ankieta, due: "2027-03-31", moved_on: "2027-01-10", earlier: [{ due: "2022-08-31", moved_on: "2022-10-14" }] });
    expect(moved.text).toContain("31 sie 2022 → 31 gru 2026 → 31 mar 2027");
    const reply2 = await call("add_event", { case_id: 3, date: "2026-12-20", kind: "response" });
    const reply2Id = /zdarzenie (\S+) /.exec(reply2.text)![1];
    expect((await call("save_analysis", { case_id: 3, event_id: reply2Id, summary: "Znowu.", commitments: [{ label: "Ankieta", due: "2027-06-30", replaces: ankieta }] })).text).toContain(
      "Przesunięte obietnice: Ankieta",
    );
    expect((await call("link_cases", { case_id: 3, other_case_id: 1 })).text).toContain("Powiązano");
    expect((await call("link_cases", { case_id: 3, other_case_id: 1, unlink: true })).text).toContain("Rozłączono");

    const st = await call("get_stats");
    expect(st.text).toContain("## Według sygnatury");
    expect(st.text).toContain("TM:");
    expect(st.text).toContain("przesunięcia: 3");
    expect((await call("get_overview")).text).toContain("Osoby: Anna Nowak (członek spółdzielni)");
    const report = await call("export_case", { case_id: 3 });
    expect(report.text).toContain("# Sprawa #3: Szlabany");
    expect(report.text).toContain("Jan Nowak (pełnomocnik – Anna Nowak, zakres: sprawy lokalu)");

    const dup = await call("add_event", { case_id: 1, date: "2026-09-17", kind: "response" });
    const dupId = /zdarzenie (\S+) /.exec(dup.text)![1];
    expect((await call("link_events", { case_id: 3, event_id: replyId, other_case_id: 1, other_event_id: dupId })).text).toContain("Połączono");
    expect((await call("update_event", { case_id: 3, event_id: replyId, letter_date: "", sender_id: "" })).isError).toBe(false);
    expect((await call("save_person", { person_id: proxyId, delete: true })).text).toContain("Usunięto Jan Nowak");
    expect((await call("save_person", { delete: true })).isError).toBe(true);
  });

  it("goes from a described problem to a checked letter, and up the ladder", async () => {
    await call("save_coop", { name: "SM Testowa", address: "ul. Prosta 1", city: "Miasto" });
    const started = await call("start_case", { title: "Iskrząca lampa", facts: "Lampa na klatce iskrzy od wczoraj.", files: [path.join(dir, "odpowiedz.pdf")] });
    expect(started.text).toContain("PILNE");
    expect(started.text).toContain("import_law");
    expect(started.text).toContain("ZGŁOSZENIE USTERKI");
    const id = Number(/#(\d+)/.exec(started.text)![1]);
    const draft = /projektem \[(\S+)\]/.exec(started.text)![1];

    const saved = await call("save_draft", { case_id: id, draft_id: draft, body: "Treść pisma. art. 99 Kodeksu cywilnego" });
    expect(saved.text).toContain("art. 99 (Kodeks cywilny): dokumentu nie ma w bazie");
    expect((await call("get_draft", { case_id: id, draft_id: draft })).text).toContain("Treść pisma.");
    expect((await call("save_draft", { case_id: id, title: "bez treści" })).isError).toBe(true);
    expect((await call("check_citations", { text: "art. 1 ustawy Prawo budowlane" })).text).toContain("✗ art. 1");

    await call("send_draft", { case_id: id, draft_id: draft, date: "2026-01-05", reply_deadline: { days: 14, basis: "manual" } });
    expect((await call("get_case", { case_id: id })).text).toContain("Bez potwierdzenia złożenia");
    expect((await call("get_overview")).text).toMatch(/Cerber przygotował projekty[\s\S]*„Ponaglenie: Iskrząca lampa”[\s\S]*Pilne[\s\S]*Projekty pism do wysłania/);
    expect((await call("suggest_reply", { case_id: id })).text).toContain("PONAGLENIE");

    expect((await call("set_organ_rule", { organ: "council", reply: { months: 3, days: 14, source: "Statut § 24" } })).text).toContain("3 mies. + 14 dni");
    await call("set_organ_rule", { organ: "board", appeal: { days: 14, source: "Statut § 23" } });
    const interim = await call("add_event", { case_id: id, date: "2026-01-10", kind: "response", answers: [] });
    expect(interim.text).toContain("Nadal otwarte");
    const refusal = await call("add_event", { case_id: id, date: "2026-02-02", kind: "response" });
    const ev = /zdarzenie (\S+) /.exec(refusal.text)![1];
    const analysis = await call("save_analysis", { case_id: id, event_id: ev, summary: "Odmowa", decision: "refused", formal: { signer: "board" }, points: [{ point: "Naprawa", answered: "no", reply: "Proszę o naprawę." }] });
    expect(analysis.text).toContain("Odwołanie do Rady Nadzorczej – 16 lut 2026");
    expect((await call("suggest_reply", { case_id: id })).text).toMatch(/kind=appeal, addressee=council[\s\S]*Proszę o naprawę\./);
    const reply = await call("suggest_reply", { case_id: id, variant: "missing", excuses: ["no_money"], days: 14 });
    expect(reply.text).toMatch(/days=14[\s\S]*Powołanie się na brak środków/);
    const plain = await call("create_case", { title: "Winda stoi", category: "defect" });
    const other = Number(/#(\d+)/.exec(plain.text)![1]);
    expect((await call("get_case", { case_id: other })).text).toContain("temat (prawdopodobnie equipment)");
    expect((await call("complete_case", { case_id: other, topic: "equipment" })).text).toContain("Dane są kompletne");
    expect((await call("update_event", { case_id: id, event_id: ev, date: "2026-02-03" })).text).toContain("17 lut 2026");
    expect((await call("get_case", { case_id: id })).text).toContain("Droga sprawy:");
    expect((await call("set_filing_rule", { category: "documents", member_only: true, source: "§ 4" })).text).toContain("tylko członek");
    const prompt = await client.getPrompt({ name: "co_nowego" });
    expect(JSON.stringify(prompt.messages)).toContain("suggest_reply");
  });

  it("reads a saved .eml with its attachment", async () => {
    const f = path.join(dir, "mail.eml");
    fs.writeFileSync(
      f,
      ["From: Biuro <biuro@example.pl>", "Subject: Odpowiedz", "Content-Type: multipart/mixed; boundary=b", "", "--b", "Content-Type: text/plain", "", "Naprawa jutro.", "--b", 'Content-Type: application/pdf; name="pismo.pdf"', "Content-Transfer-Encoding: base64", "", Buffer.from(samplePdf("Pismo")).toString("base64"), "--b--", ""].join("\r\n"),
    );
    const r = await call("read_scan", { path: f });
    expect(r.text).toContain("E-mail (.eml)");
    expect(r.text).toContain("Naprawa jutro.");
    expect(r.images).toBe(1);
  });

  it("notes a call, an observation, a cost and the time to sue", async () => {
    const id = Number(/#(\d+)/.exec((await call("create_case", { title: "Uchwała walnego", category: "membership" })).text)![1]);
    expect((await call("note_call", { case_id: id, date: "2026-10-05", who: "Sekretariat", text: "Wyślą kopię.", promise: "kopia uchwały", due: "2026-10-12" })).text).toContain("kopia uchwały, do 12 paź 2026");
    expect((await call("add_observation", { case_id: id, date: "2026-10-05", what: "Hałas", value: "2 godziny" })).text).toContain("Razem: 1");
    const f = path.join(dir, "rachunek.txt");
    fs.writeFileSync(f, "30 zł");
    expect((await call("add_cost", { case_id: id, date: "2026-10-05", kind: "cost", label: "Odpis", amount: 30.5, file: f })).text).toContain("30,50 zł");
    expect((await call("add_cost", { case_id: id, date: "2062-10-05", kind: "cost", label: "Odpis", amount: 1, file: f })).isError).toBe(true);
    expect((await call("set_suit_deadline", { case_id: id, meeting: "2026-09-05", from: "meeting" })).text).toContain("17 paź 2026");
    expect((await call("suggest_reply", { case_id: id, variant: "claim" })).text).toMatch(/claim=true[\s\S]*Do zapłaty pozostaje 30,50 zł/);
    expect((await call("save_draft", { case_id: id, title: "Wezwanie", body: "Treść", claim: true })).isError).toBeFalsy();
    expect((await call("get_case", { case_id: id })).text.match(/rachunek\.txt/g)!.length).toBeGreaterThan(0);
  });

  it("reports errors instead of crashing", async () => {
    const r = await call("get_case", { case_id: 404 });
    expect(r.isError).toBe(true);
    expect(r.text).toContain("Nie ma sprawy #404");
  });

  it("files things from the inbox into a case or a new one", async () => {
    process.env.CERBER_DATA_DIR = path.join(dir, "data");
    try {
      const [reply, photo] = await takeDropped(
        [
          { name: "odp.eml", data: new TextEncoder().encode("From: biuro@example.org\r\nSubject: Domofon na klatce\r\nDate: Fri, 16 Oct 2026 10:00:00 +0200\r\n\r\nNaprawimy.") },
          { name: "a.jpg", data: new Uint8Array([1]) },
        ],
        "Rozbita szyba w bramie",
      );
      const id = /#(\d+)/.exec((await call("create_case", { title: "Domofon na klatce", category: "defect" })).text)![1];
      expect((await call("get_overview")).text).toContain("Skrzynka");
      expect((await call("get_inbox")).text).toContain(`pasuje: #${id}`);
      expect((await call("get_inbox", { item_id: reply.id })).text).toContain("Naprawimy.");
      expect((await call("file_inbox", { item_id: reply.id, case_id: Number(id) })).text).toContain("2026-10-16");
      const started = await call("start_case", { title: "Rozbita szyba w bramie", facts: "Szyba jest rozbita.", inbox_id: photo.id });
      expect(started.text).toContain("Utworzono sprawę");
      expect(started.text).toContain("a.jpg");
      expect((await call("get_inbox")).text).toBe("Skrzynka jest pusta.");
    } finally {
      delete process.env.CERBER_DATA_DIR;
    }
  });
});
