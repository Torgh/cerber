import { describe, expect, it } from "vitest";
import { GET as draft } from "@/app/api/drafts/[caseId]/[draftId]/route";
import { GET as paper } from "@/app/api/papers/route";
import * as ops from "./ops";
import { attorneyBody, signaturesHtml, signerHint } from "./papers";
import { presend } from "./presend";
import { mutate } from "./server/db";
import { withTempDataDir } from "./testUtils";
import { emptyDb, type Db } from "./types";

withTempDataDir();
const URL_ = "http://127.0.0.1:3200";

function people(db: Db) {
  ops.saveCoop(db, { name: "SM Testowa", address: "ul. Prosta 1", city: "Miasto" });
  const member = ops.savePerson(db, { name: "Anna Testowa", role: "member", address: "ul. Prosta 2/3" });
  const proxy = ops.savePerson(db, { name: "Jan Testowy", role: "proxy", proxyFor: member.id });
  return { member, proxy };
}

describe("power of attorney", () => {
  it("names both people and the case, leaves out the general meeting, and dots what is unknown", () => {
    const db = emptyDb();
    const { member, proxy } = people(db);
    const body = attorneyBody(db, { member, proxy, subject: "Kopie uchwał" });
    expect(body).toMatch(/Anna Testowa\nul\. Prosta 2\/3[\s\S]*Jan Testowy\n\.{5,}[\s\S]*SM Testowa, ul\. Prosta 1, w sprawie: Kopie uchwał\./);
    expect(body).toContain("nie obejmuje udziału w Walnym Zgromadzeniu");
    expect(attorneyBody(emptyDb(), {})).toContain("w sprawach dotyczących mojego lokalu");
  });

  it("is hinted only when somebody else signed where a member must", () => {
    const db = emptyDb();
    const { member, proxy } = people(db);
    const c = ops.createCase(db, { title: "Kopie", category: "documents" });
    ops.addEvent(db, c.id, { date: "2026-10-01", kind: "submitted", senderId: proxy.id, replyDeadline: null });
    expect(signerHint(db, c)).toBeUndefined();
    ops.setFilingRule(db, { category: "documents", memberOnly: true, source: "Regulamin § 4" });
    expect(signerHint(db, c)).toMatchObject({ why: "Regulamin § 4", sender: { id: proxy.id }, member: { id: member.id } });
    ops.addEvent(db, c.id, { date: "2026-10-02", kind: "letter", senderId: member.id, replyDeadline: null });
    expect(signerHint(db, c)).toBeUndefined();
  });

  it("is served as a page and a Word file", async () => {
    const { member } = await mutate((db) => {
      ops.createCase(db, { title: "Kopie", category: "documents" });
      return people(db);
    });
    const page = await paper(new Request(`${URL_}/api/papers?case=1&member=${member.id}`));
    expect(await page.text()).toContain("PEŁNOMOCNICTWO");
    expect((await paper(new Request(`${URL_}/api/papers?format=docx`))).headers.get("content-disposition")).toContain(".docx");
    expect((await paper(new Request(`${URL_}/api/papers?member=nikt`))).status).toBe(404);
    expect((await paper(new Request(`${URL_}/api/papers?case=x`))).status).toBe(400);
  });
});

describe("group letters", () => {
  it("adds one sentence above the copies and takes it back", () => {
    const db = emptyDb();
    const c = ops.createCase(db, { title: "Winda", category: "defect" });
    const d = ops.addDraft(db, c.id, "Skarga", "Treść", { addressee: "admin", cc: ["board"], group: [" Ewa Nowa, ul. Prosta 4 ", ""] });
    const both = "Treść\n\nPismo popierają także osoby z załączonej listy podpisów.\n\nDo wiadomości: Zarząd";
    expect(d).toMatchObject({ body: both, group: ["Ewa Nowa, ul. Prosta 4"] });
    ops.updateDraft(db, c.id, d.id, { cc: ["board"], group: [] });
    expect(d.body).toBe(both);
    expect(presend(db, c, d, "2026-10-01").some((x) => x.text.startsWith("Pismo zbiorowe"))).toBe(true);
    ops.updateDraft(db, c.id, d.id, { group: null });
    expect(d).toMatchObject({ body: "Treść\n\nDo wiadomości: Zarząd", group: undefined });
  });

  it("prints a sheet with the neighbours, escaped, and blank rows", async () => {
    const id = await mutate((db) => {
      const c = ops.createCase(db, { title: "Winda", category: "defect" });
      ops.addDraft(db, c.id, "Zwykłe", "Treść");
      return ops.addDraft(db, c.id, "Skarga <b>", "Treść", { group: ["Ewa Nowa, ul. Prosta 4, m. 2", "Jan"] }).id;
    });
    const get = (draftId: string) => draft(new Request(`${URL_}/api/drafts/1/${draftId}?format=signatures`), { params: Promise.resolve({ caseId: "1", draftId }) });
    const html = await (await get(id)).text();
    expect(html).toContain("<td>1</td><td>Ewa Nowa</td><td>ul. Prosta 4, m. 2</td><td></td>");
    expect(html).toContain("Skarga &lt;b&gt;");
    expect(html.match(/<tr>/g)).toHaveLength(11);
    const plain = await mutate((db) => db.cases[0].drafts[0].id);
    expect((await get(plain)).status).toBe(404);
    expect(signaturesHtml({}, { id: "x", at: "", title: "T", body: "" }, "2026-10-01")).toContain("LISTA PODPISÓW");
  });
});
