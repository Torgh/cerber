/** Sending: only what the user confirmed, once, encrypted, and recorded with a copy. No real mail server is used. */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import * as ops from "@/lib/ops";
import { draftVersion } from "@/lib/package";
import { mutate, readDb } from "@/lib/server/db";
import { parseEml } from "@/lib/server/eml";
import { deleteStored, readStored, storeFile } from "@/lib/server/files";
import { mailAccount } from "@/lib/server/mail";
import { withTempDataDir } from "@/lib/testUtils";
import { POST as send } from "./send/route";
import { GET as state } from "./state/route";

const smtp = vi.hoisted(() => ({ options: [] as Record<string, unknown>[], sent: [] as { envelope: { from: string; to: string[] }; raw: string }[], fail: undefined as unknown }));
vi.mock("nodemailer", () => ({
  default: {
    createTransport: (o: Record<string, unknown>) => {
      smtp.options.push(o);
      return {
        close: () => {},
        sendMail: async (m: { envelope: { from: string; to: string[] }; raw: string }) => {
          if (smtp.fail) throw smtp.fail;
          smtp.sent.push(m);
          return { accepted: m.envelope.to, rejected: [], response: "250 OK queued as TEST" };
        },
      };
    },
  },
}));

withTempDataDir();
const ORIGIN = "http://127.0.0.1:3200";

beforeEach(() => {
  Object.assign(smtp, { options: [], sent: [], fail: undefined });
  vi.stubEnv("CERBER_SMTP_HOST", "smtp.example.org");
  vi.stubEnv("CERBER_SMTP_USER", "jan@example.org");
  vi.stubEnv("CERBER_SMTP_PASSWORD", "test");
});
afterEach(() => vi.unstubAllEnvs());

async function setup(body = "Miasto, {data}\n\nProszę o naprawę.") {
  return mutate((db) => {
    ops.saveCoop(db, { name: "SM Testowa", address: "ul. Prosta 1", city: "Miasto", email: "sm@example.org", adminEmail: "adm@example.org" });
    ops.setDeadlineRule(db, "defect", 14, "Regulamin § 1");
    const c = ops.createCase(db, { title: "Winda", category: "defect" });
    return ops.addDraft(db, c.id, "Zgłoszenie: Winda", body, { kind: "submitted", addressee: "admin", cc: ["board"] });
  });
}
const post = (body: unknown, headers: Record<string, string> = { Origin: ORIGIN }) => send(new Request(`${ORIGIN}/api/send`, { method: "POST", headers, body: JSON.stringify(body) }));

describe("sending a letter", () => {
  it("sends the confirmed letter over TLS and records it with a copy", async () => {
    const d = await setup();
    const ask = { caseId: 1, draftId: d.id, version: draftVersion(d), to: "adm@example.org", cc: ["sm@example.org"] };
    const res = await post(ask);
    expect(res.status).toBe(200);
    expect(smtp.options[0]).toMatchObject({ host: "smtp.example.org", port: 465, secure: true });
    expect(smtp.sent[0].envelope).toEqual({ from: "jan@example.org", to: ["adm@example.org", "sm@example.org"] });
    const mail = parseEml(Buffer.from(smtp.sent[0].raw));
    expect(mail).toMatchObject({ subject: "Zgłoszenie: Winda", fromEmail: "jan@example.org" });
    expect(mail.body).toContain("Proszę o naprawę.");
    expect(mail.attachments[0].name).toBe("Zgłoszenie Winda.pdf");
    expect(smtp.sent[0].raw).not.toContain("X-Unsent");
    expect(smtp.sent[0].raw).toMatch(/^Message-ID: <[0-9a-f]{32}@example\.org>\r$/m);

    const c = (await readDb()).cases[0];
    expect(c.drafts[0].sentAt).toBeTruthy();
    expect(c.events[0]).toMatchObject({ kind: "submitted", method: "email", addressee: "admin", cc: ["board"] });
    expect(c.events[0].description).toContain("250 OK queued as TEST");
    expect(c.deadlines).toHaveLength(1);
    expect(new TextDecoder().decode(await readStored(c.events[0].files[0]))).toBe(smtp.sent[0].raw);

    expect((await post(ask)).status).toBe(409); // already sent
    expect(smtp.sent).toHaveLength(1);
  });

  it("sends once when clicked twice", async () => {
    const d = await setup();
    const ask = { caseId: 1, draftId: d.id, version: draftVersion(d), to: "adm@example.org", cc: ["sm@example.org"] };
    const all = await Promise.all([post(ask), post(ask)]);
    expect(all.map((r) => r.status).sort()).toEqual([200, 409]);
    expect(smtp.sent).toHaveLength(1);
  });

  it("refuses anything the user has not confirmed", async () => {
    const d = await setup();
    const ask = { caseId: 1, draftId: d.id, version: draftVersion(d), to: "adm@example.org", cc: ["sm@example.org"] };
    expect((await post(ask, {})).status).toBe(403);
    expect((await post(ask, { Origin: "https://example.com" })).status).toBe(403);
    expect((await post({ ...ask, to: "inny@example.org" })).status).toBe(409);
    expect((await post({ ...ask, cc: [] })).status).toBe(409);
    expect((await post({ ...ask, version: "stara" })).status).toBe(409);
    await mutate((db) => ops.updateDraft(db, 1, d.id, { body: "[adres i kontakt]" }));
    const blank = (await readDb()).cases[0].drafts[0];
    expect(await (await post({ ...ask, version: draftVersion(blank) })).text()).toContain("puste miejsca");
    vi.stubEnv("CERBER_SMTP_PASSWORD", "");
    expect((await post(ask)).status).toBe(400);
    expect(smtp.sent).toEqual([]);
  });

  it("does not leave an attachment behind without a word", async () => {
    await setup();
    const doc = await storeFile("umowa.docx", new Uint8Array([1, 2, 3]));
    const d = await mutate((db) => ops.updateDraft(db, 1, db.cases[0].drafts[0].id, { files: [doc] }));
    const ask = { caseId: 1, draftId: d.id, version: draftVersion(d), to: "adm@example.org", cc: ["sm@example.org"] };
    await deleteStored(doc);
    expect(await (await post(ask)).text()).toContain("umowa.docx");
    expect(smtp.sent).toEqual([]);
    const again = await storeFile("umowa.docx", new Uint8Array([1, 2, 3]));
    await mutate((db) => Object.assign(db.cases[0].drafts[0].files![0], again));
    const now = (await readDb()).cases[0].drafts[0];
    expect((await post({ ...ask, version: draftVersion(now) })).status).toBe(200);
    expect(parseEml(Buffer.from(smtp.sent[0].raw)).attachments.map((a) => a.name)).toEqual(["Zgłoszenie Winda.pdf", "umowa.docx"]);
  });

  it("sends to an outside body at the address typed in the app", async () => {
    await setup();
    const d = await mutate((db) => ops.addDraft(db, 1, "Zawiadomienie", "Treść", { addressee: "external", authority: "Urząd" }));
    const ask = { caseId: 1, draftId: d.id, version: draftVersion(d), cc: [] };
    expect((await post({ ...ask, to: "urzad@example.org\r\nBcc: x@example.org" })).status).toBe(409);
    expect((await post({ ...ask, to: "urzad@example.org" })).status).toBe(200);
    expect(smtp.sent[0].envelope.to).toEqual(["urzad@example.org"]);
  });

  it.each([
    [{ code: "EAUTH", responseCode: 535 }, "Nic nie wysłano"],
    [{ code: "EENVELOPE", responseCode: 550 }, "serwer poczty odmówił (550)"],
    [{ code: "ESOCKET", originalCode: "ECONNREFUSED" }, "brak połączenia"],
    [{ code: "ECONNECTION" }, "nie wiadomo, czy pismo wyszło"],
  ])("says what happened when sending fails: %o", async (err, text) => {
    const d = await setup();
    smtp.fail = Object.assign(new Error("x"), err);
    const res = await post({ caseId: 1, draftId: d.id, version: draftVersion(d), to: "adm@example.org", cc: ["sm@example.org"] });
    expect(res.status).toBe(502);
    expect(((await res.json()) as { error: string }).error).toContain(text);
    expect((await readDb()).cases[0].drafts[0].sentAt).toBeUndefined();
  });

  it("shows the app the sender's address, never the password", async () => {
    vi.stubEnv("CERBER_SMTP_PASSWORD", "tajne-haslo-testowe");
    const body = await (await state(new Request(`${ORIGIN}/api/state`))).text();
    expect(JSON.parse(body).mailFrom).toBe("jan@example.org");
    expect(body).not.toContain("tajne-haslo-testowe");
  });
});

describe("the mail account", () => {
  const env = { CERBER_SMTP_HOST: "h", CERBER_SMTP_USER: "login", CERBER_SMTP_PASSWORD: "p" };
  it("needs a host, a login and a valid sender", () => {
    expect(mailAccount({})).toBeUndefined();
    expect(mailAccount(env)).toBeUndefined(); // the login is not an address
    expect(mailAccount({ ...env, CERBER_MAIL_FROM: "jan@example.org", CERBER_SMTP_PORT: "587" })).toEqual({ host: "h", port: 587, user: "login", password: "p", from: "jan@example.org" });
    expect(mailAccount({ ...env, CERBER_MAIL_FROM: "jan@example.org", CERBER_SMTP_PORT: "x" })).toBeUndefined();
  });
});
