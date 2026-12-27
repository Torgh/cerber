import { describe, expect, it } from "vitest";
import { caseText } from "./format";
import { calendar } from "./ics";
import { firstLetter, replyLetter, shortSource, suggestedVariants, VARIANT_LABEL, type LetterVariant } from "./letters";
import { letterHtml, letterLines } from "./letterView";
import * as ops from "./ops";
import { presend } from "./presend";
import { reminder } from "./remind";
import { letterDocx } from "./server/docx";
import { emptyDb, type FileRef } from "./types";

const photo: FileRef = { id: "photo001", name: "zdjecie.jpg", mime: "image/jpeg", size: 1 };

/** A letter to the Board, an incomplete refusal from it, rules for everyone. */
function setup() {
  const db = emptyDb();
  ops.saveCoop(db, { name: "SM Testowa", address: "ul. Prosta 1", city: "Miasto" });
  const jan = ops.savePerson(db, { name: "Jan Testowy", role: "member", address: "ul. Prosta 2/3" });
  ops.setDeadlineRule(db, "complaint", 30, "Statut § 14 ust. 2 – Zarząd odpowiada w 30 dni");
  ops.setOrganRule(db, "council", { reply: { months: 1, days: 0, source: "Statut § 15" } });
  ops.setOrganRule(db, "board", { appeal: { days: 14, source: "Statut § 14 ust. 3" } });
  const c = ops.createCase(db, { title: "Hałas", category: "complaint", description: "Hałas po 22.", topic: "structure" });
  ops.addEvent(db, c.id, { date: "2026-09-01", kind: "submitted", addressee: "board", senderId: jan.id });
  return { db, c, jan };
}
function withReply(signer: "board" | "admin" | "council" = "board") {
  const s = setup();
  const { event } = ops.addEvent(s.db, s.c.id, { date: "2026-09-10", kind: "response", reference: "ZA/1", letterDate: "2026-09-08" });
  ops.saveAnalysis(s.db, s.c.id, event.id, {
    summary: "Odmowa.",
    decision: "refused",
    formal: { signer, justification: false },
    points: [
      { point: "Pomiar hałasu", answered: "no", note: "TAJNA NOTATKA", reply: "Zarząd pominął żądanie pomiaru hałasu.", basis: "Statut § 14" },
      { point: "Godziny pracy", answered: "partly", note: "TAJNA NOTATKA" },
      { point: "Kopia umowy", answered: "yes" },
    ],
    issues: [{ text: "TAJNE ZASTRZEŻENIE" }],
  });
  return { ...s, event };
}

describe("letters", () => {
  it("puts together the first letter, with gaps where data is missing", () => {
    const { db, jan } = setup();
    const l = firstLetter(db, { title: "Lampa", category: "complaint", addressee: "board", senderId: jan.id, facts: "Nie świeci.", demands: ["naprawę.", " ", "protokół"], support: [{ cite: "art. 61 ustawy Prawo budowlane", claim: "obowiązek" }], attachments: ["foto.jpg"] });
    expect(l).toMatchObject({ kind: "submitted", addressee: "board", title: "Skarga: Lampa" });
    for (const x of ["Jan Testowy\nul. Prosta 2/3", "Miasto, {data}", "Zarząd\nSM Testowa\nul. Prosta 1", "SKARGA", "1. naprawę;\n2. protokół.", "- art. 61 ustawy Prawo budowlane: obowiązek", "Termin: 30 dni od złożenia pisma (Statut § 14 ust. 2)", "Załączniki:\n1. foto.jpg"])
      expect(l.body).toContain(x);
    const empty = firstLetter({ ...emptyDb() }, { title: "X", category: "defect", addressee: "admin", facts: "", demands: [], support: [] });
    expect(empty.body).toContain("[nazwa spółdzielni]");
    expect(empty.body).not.toMatch(/Termin:/); // no rule, no made-up deadline
  });

  it("never lets private notes or dashes into a letter", () => {
    const { db, c } = withReply();
    ops.setFilingRule(db, { category: "complaint", template: "{nadawca}\n{żądania}", source: "§ 1" });
    for (const variant of Object.keys(VARIANT_LABEL) as LetterVariant[]) {
      const l = replyLetter(db, c, "2026-11-20", { variant });
      expect(l.body).not.toMatch(/TAJN/);
      expect(`${l.title}${l.body}`).not.toMatch(/[–—]/);
    }
  });

  it("writes a reminder about an ignored letter and about a broken promise", () => {
    const { db, c } = setup();
    expect(suggestedVariants(c, "2026-10-10")[0]).toBe("reminder");
    const l = replyLetter(db, c, "2026-10-10", { variant: "reminder", days: 7 });
    expect(l).toMatchObject({ kind: "reminder", addressee: "board" });
    expect(l.body).toContain("Termin odpowiedzi upłynął 1 października 2026 r. (Statut § 14 ust. 2)");
    expect(l.body).toContain("w terminie 7 dni od otrzymania");
    expect(l.body).toContain("skieruję sprawę do Rady Nadzorczej (Statut § 15)");
    ops.addEvent(db, c.id, { date: "2026-10-10", kind: "reminder" });
    expect(suggestedVariants(c, "2026-12-01")[0]).toBe("council");
    ops.addEvent(db, c.id, { date: "2026-12-01", kind: "response" });
    ops.addDeadline(db, c.id, { party: "coop", label: "naprawa", due: "2026-12-05", basis: "letter" }, "2026-12-01");
    expect(replyLetter(db, c, "2026-12-20", { variant: "reminder" }).body).toContain("Zapowiedzieli Państwo: naprawa");
  });

  it("answers the skipped points and appeals from a refusal of the Board", () => {
    const { db, c } = withReply();
    expect(suggestedVariants(c, "2026-09-12").slice(0, 2)).toEqual(["council", "missing"]);
    const m = replyLetter(db, c, "2026-09-12", { variant: "missing" }).body;
    expect(m).toContain("1. Zarząd pominął żądanie pomiaru hałasu. Podstawa: Statut § 14.");
    expect(m).toContain("2. Godziny pracy: punkt załatwiono tylko częściowo.");
    expect(m).not.toContain("Kopia umowy");
    expect(replyLetter(db, c, "2026-09-12", { variant: "missing", points: [2] }).body).toContain("Kopia umowy");
    const a = replyLetter(db, c, "2026-09-12", { variant: "council" });
    expect(a).toMatchObject({ kind: "appeal", addressee: "council", title: "Odwołanie: Hałas" });
    expect(a.body).toContain("Odwołuję się od stanowiska Zarządu z 8 września 2026 r. (ZA/1), otrzymanego 10 września 2026 r.");
    expect(a.body).toContain("brak uzasadnienia");
  });

  it("asks the Board first when only the administration has answered, and goes to the meeting after the council", () => {
    const admin = withReply("admin");
    expect(suggestedVariants(admin.c, "2026-09-12")[0]).toBe("board");
    expect(replyLetter(admin.db, admin.c, "2026-09-12", { variant: "board" }).body).toContain("podpisała administracja, a nie Zarząd");
    expect(replyLetter(admin.db, admin.c, "2026-09-12", { variant: "council" }).title).toMatch(/^Skarga/);
    const council = withReply("council");
    expect(suggestedVariants(council.c, "2026-09-12")[0]).toBe("assembly");
    expect(replyLetter(council.db, council.c, "2026-09-12", { variant: "assembly" }).addressee).toBe("assembly");
  });

  it("proposes nothing while an answer is due, and never calls a letter of the Board one of the council", () => {
    const { db, c } = withReply();
    ops.addEvent(db, c.id, { date: "2026-09-15", kind: "appeal" });
    expect(suggestedVariants(c, "2026-09-20")).toEqual([]);
    const l = replyLetter(db, c, "2026-09-20", { variant: "assembly" }).body;
    expect(l).toContain("Rady Nadzorczej z [data pisma], otrzymanego [data otrzymania].");
    expect(l).not.toContain("r..");
  });

  it("warns about an act amended since its consolidated text", () => {
    const { db, c } = setup();
    ops.saveLaw(db, { title: "Prawo budowlane", sections: [{ ref: "Art. 61", text: "x" }], law: { act: "DU/1994/414", text: "DU/2026/524", date: "2026-04-20", checkedAt: "2026-10-01", amendedBy: [{ act: "DU/2026/600", date: "2026-09-01" }] } });
    const d = ops.addDraft(db, c.id, "x", "art. 61 ustawy Prawo budowlane");
    const warned = (day: string) => presend(db, c, d, day).some((x) => x.text.includes("ISAP"));
    expect([warned("2026-08-01"), warned("2026-10-01")]).toEqual([false, true]);
  });

  it("notifies an outside body and refuses to answer a reply that is not there", () => {
    const { db, c } = setup();
    const l = replyLetter(db, c, "2026-10-10", { variant: "outside" });
    expect(l).toMatchObject({ addressee: "external", authority: "Powiatowy Inspektorat Nadzoru Budowlanego" });
    expect(l.body).toContain("[adres organu]");
    expect(() => replyLetter(db, c, "2026-10-10", { variant: "missing" })).toThrow("odpowiedzi");
    expect(shortSource("Regulamin § 4 (DEMO); dalej")).toBe("Regulamin § 4");
  });
});

describe("drafts", () => {
  it("keeps what a draft becomes, and gives it to the letter that is sent", () => {
    const { db, c, jan } = setup();
    const { title, body, ...meta } = replyLetter(db, c, "2026-10-10", { variant: "council" });
    const d = ops.addDraft(db, c.id, title, body, { ...meta, files: [photo] });
    expect(caseText(c, "2026-10-10", db)).toContain("zdjecie.jpg [file photo001]");
    ops.updateDraft(db, c.id, d.id, { body: `${d.body}\nPS`, senderId: jan.id });
    expect(d.editedAt).toBeTruthy();
    expect(() => ops.updateDraft(db, c.id, d.id, { body: " " })).toThrow("puste");
    expect(() => ops.updateDraft(db, c.id, d.id, { kind: "response" })).toThrow("ode mnie");
    const { event, deadline } = ops.sendDraft(db, c.id, d.id, { date: "2026-10-12" });
    expect(event).toMatchObject({ kind: "appeal", addressee: "council", senderId: jan.id, files: [{ id: "photo001" }] });
    expect(deadline?.due).toBe("2026-11-12");
    expect(d.body).toContain("Miasto, 12 października 2026 r.");
    expect(() => ops.updateDraft(db, c.id, d.id, { title: "x" })).toThrow("wysłane");
    expect(() => ops.removeDraftFile(db, c.id, d.id, photo.id)).toThrow("wysłane");
    expect(ops.unreferenced(db, ops.deleteDraft(db, c.id, d.id))).toEqual([]); // the letter still has the photo
  });

  it("starts a case together with its letter", () => {
    const db = emptyDb();
    const r = ops.startCase(db, { title: "Lampa", category: "defect", urgent: true, topic: "electric", draft: { title: "Zgłoszenie", body: "x", addressee: "external", authority: "PINB", files: [photo] } });
    expect(r.case).toMatchObject({ urgent: true, topic: "electric", stage: "draft" });
    expect(r.draft).toMatchObject({ kind: "submitted", authority: "PINB" });
    ops.updateDraft(db, 1, r.draft.id, { addressee: "board" });
    expect(r.draft.authority).toBeUndefined();
    expect(ops.removeDraftFile(db, 1, r.draft.id, photo.id)).toEqual(photo);
    expect(() => ops.removeDraftFile(db, 1, r.draft.id, photo.id)).toThrow("pliku");
  });

  it("keeps a file removed from a draft in the trash", () => {
    const db = emptyDb();
    const { draft } = ops.startCase(db, { title: "Lampa", category: "defect", draft: { title: "Zgłoszenie", body: "x", files: [photo] } });
    const remove = () => {
      ops.removeDraftFile(db, 1, draft.id, photo.id);
      return db.trash.at(-1)!;
    };
    expect(remove()).toMatchObject({ kind: "file", label: "Załącznik zdjecie.jpg", caseId: 1, draftId: draft.id });
    expect(ops.unreferenced(db, [photo])).toEqual([]); // stays on disk
    ops.restoreTrash(db, db.trash[0].id);
    expect(draft.files).toEqual([photo]);
    expect(db.trash).toEqual([]);

    // Nowhere to put it back: it stays in the trash.
    const { id } = remove();
    ops.deleteDraft(db, 1, draft.id);
    expect(() => ops.restoreTrash(db, id)).toThrow("Najpierw przywróć projekt");
    ops.restoreTrash(db, db.trash.at(-1)!.id);
    ops.sendDraft(db, 1, draft.id, { date: "2026-10-12" });
    expect(() => ops.restoreTrash(db, id)).toThrow("wysłane bez tego pliku");
    expect(db.trash.map((x) => x.id)).toEqual([id]);
    expect(ops.unreferenced(db, ops.dropTrash(db, () => true))).toEqual([photo]);
  });

  it("checks a letter before it goes out", () => {
    const { db, c } = setup();
    const levels = (d: Parameters<typeof presend>[2], today = "2026-10-10") => presend(db, c, d, today).map((x) => `${x.level}: ${x.text}`).join("\n");
    const d = ops.addDraft(db, c.id, "x", "[adres i kontakt]\nW załączeniu zdjęcia. § 99 Statutu.", { kind: "appeal" });
    d.at = "2026-10-10T00:00:00Z";
    ops.setFilingRule(db, { category: "complaint", memberOnly: true, form: "wzór nr 1", source: "Regulamin § 4" });
    const out = levels(d);
    for (const x of ["bad: Uzupełnij: [adres i kontakt]", "ok: Adresat: Rada Nadzorcza", "bad: Nie wybrano nadawcy", "warn: Wymagana forma: wzór nr 1", "§ 99 (Statut): dokumentu nie ma", "warn: Pismo wspomina o załącznikach"]) expect(out).toContain(x);
    const proxy = ops.savePerson(db, { name: "Ewa", role: "proxy", proxyScope: "lokal 3" });
    expect(levels({ ...d, senderId: proxy.id })).toContain("bad: Taki wniosek składa członek");
    ops.setFilingRule(db, { category: "complaint", source: "" });
    expect(db.filingRules).toEqual([]);
    expect(() => ops.setFilingRule(db, { category: "complaint", form: "x", source: "" })).toThrow("paragraf");
    expect(levels({ ...d, senderId: proxy.id })).toContain("warn: Pisze pełnomocnik (zakres: lokal 3)");
    expect(levels({ ...d, addressee: "external", authority: "PINB" })).toContain("ok: Adresat: PINB");
    expect(levels({ ...d, addressee: "assembly" })).toContain("warn: Adresat: Walne Zgromadzenie. Brak reguły");
    expect(levels({ ...d, kind: undefined })).toContain("Nie wybrano adresata");
    expect(levels(d, "2026-10-30")).toContain("Projekt ma 20 dni");
    ops.addDeadline(db, c.id, { party: "me", label: "Odwołanie", due: "2026-10-01", basis: "rules", appeal: true }, "2026-09-20");
    expect(levels(d)).toContain("bad: Termin na odwołanie minął");
  });
});

describe("a letter on paper", () => {
  const body = "Jan\n\nMiasto, {data}\n\nPONAGLENIE\n\nSzanowni Państwo, <b>";
  it("finds the date line and the heading, and escapes the rest", async () => {
    expect(letterLines(body, "2026-10-02").map((l) => l.kind)).toEqual(["line", "line", "date", "line", "heading", "line", "line"]);
    const html = letterHtml("T <x>", body, "2026-10-02");
    expect(html).toContain('<p class="date">Miasto, 2 października 2026 r.</p>');
    expect(html).toContain("&lt;b&gt;");
    expect(html).not.toContain("<b>");
    const docx = await letterDocx("T", body, "2026-10-02");
    expect([...docx.slice(0, 2)]).toEqual([0x50, 0x4b]);
  });
});

describe("reminders outside the app", () => {
  it("lists open deadlines as calendar entries", () => {
    const { db, c } = setup();
    ops.addDeadline(db, c.id, { party: "me", label: "Odwołanie, z bardzo długim opisem; żeby wiersz pliku kalendarza trzeba było złamać", due: "2026-10-20", basis: "manual" }, "2026-10-01");
    const ics = calendar(db, "2026-10-10", "2026-10-10T08:00:00.000Z");
    expect(ics).toContain("DTSTART;VALUE=DATE:20261001\r\nDTEND;VALUE=DATE:20261002");
    expect(ics).toContain("DTSTAMP:20261010T080000Z");
    expect(ics.match(/BEGIN:VEVENT/g)).toHaveLength(2);
    expect(ics.replace(/\r\n /g, "")).toContain("Odwołanie\\, z bardzo długim opisem\\; żeby");
    for (const line of ics.split("\r\n")) expect(new TextEncoder().encode(line).length).toBeLessThanOrEqual(75);
    ops.updateCase(db, c.id, { stage: "closed" });
    expect(calendar(db, "2026-10-10", "2026-10-10T08:00:00.000Z")).not.toContain("VEVENT");
  });

  it("names the cases to act on, or nothing", () => {
    const { db } = setup();
    expect(reminder(db, "2026-09-02")).toBeNull();
    expect(reminder(db, "2026-10-10")).toEqual({ title: "Cerber: 1 sprawa czeka na działanie", lines: ["#1 Hałas: Wyślij ponaglenie"] });
  });
});
