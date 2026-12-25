import { describe, expect, it } from "vitest";
import { checkCitations } from "./citations";
import { missingData, missingNames } from "./complete";
import { ladder } from "./escalation";
import { excuseCaution, excusesIn, EXCUSES, excuseSupport } from "./excuses";
import { bestSender, memberNeeded, nextRung } from "./filing";
import { caseText } from "./format";
import { caseSupport, firstLetter, jointCases, replyLetter, suggestedVariants } from "./letters";
import { nextStep } from "./nextStep";
import * as ops from "./ops";
import { ccEmails, emailOf, letterEml, packagePlan } from "./package";
import { presend } from "./presend";
import { chronology } from "./report";
import { searchRules, splitSections } from "./rules";
import { parseEml } from "./server/eml";
import { packagePdf } from "./server/letterPdf";
import { pdfText } from "./server/pdf";
import { caseStatus, unproven } from "./status";
import { fillTemplate, unknownFields } from "./template";
import { guessTopic, guessUrgent, ownRules, pointSupport, topicByKey } from "./topics";
import { emptyDb, type Db, type FileRef } from "./types";

const TODAY = "2026-10-20";
const RULES = `§ 1. Postanowienia ogólne. Spółdzielnia zarządza budynkami i odpowiada na wnioski.
§ 2. Winda. 1. Awarię windy usuwa konserwator w ciągu 24 godzin. 2. Spółdzielnia odpowiada na wnioski.
§ 3. Kaloryfery. Temperatura w lokalu wynosi co najmniej 20 stopni. Spółdzielnia odpowiada na wnioski.
§ 4. Rozliczenie ogrzewania. 1. Nadpłatę zwraca się w 14 dni. 2. Spółdzielnia odpowiada na wnioski.`;

function addRules(db: Db, title: string, text: string, kind: "rules" | "law" = "rules", act?: string) {
  db.rules.push({ id: `r${db.rules.length}`, title, kind, sections: splitSections(text), importedAt: "2026-01-01T00:00:00Z", ...(act ? { law: { act, text: act, date: "2026-01-01", checkedAt: "2026-01-01" } } : {}) });
}

/** A letter to the Board with an answer signed as given. */
function answered(signer: "board" | "admin" | "council" | undefined = "admin", extra: Partial<Parameters<typeof ops.saveAnalysis>[3]> = {}) {
  const db = emptyDb();
  ops.saveCoop(db, { name: "SM Testowa", address: "ul. Prosta 1", city: "Miasto", email: "sm@example.org", adminEmail: "adm@example.org" });
  const jan = ops.savePerson(db, { name: "Jan Testowy", role: "member", address: "ul. Prosta 2/3" });
  const ewa = ops.savePerson(db, { name: "Ewa Testowa", role: "proxy", proxyFor: jan.id });
  ops.setDeadlineRule(db, "defect", 30, "Regulamin § 1");
  const c = ops.createCase(db, { title: "Winda stoi", category: "defect", description: "Winda nie działa." });
  ops.addEvent(db, c.id, { date: "2026-09-01", kind: "submitted", addressee: "board", senderId: ewa.id });
  const { event } = ops.addEvent(db, c.id, { date: "2026-09-10", kind: "response", reference: "ZA/1" });
  ops.saveAnalysis(db, c.id, event.id, {
    summary: "Brak środków na naprawę.",
    formal: signer && { signer },
    points: [
      { point: "Naprawa windy", answered: "no", gap: "refused" },
      { point: "Protokół z przeglądu", answered: "no", gap: "skipped" },
      { point: "Termin prac", answered: "partly", gap: "undone" },
      { point: "Kto odpowiada", answered: "no" },
    ],
    ...extra,
  });
  return { db, c, event, jan, ewa };
}

describe("what a report is about", () => {
  it.each([
    ["Sąsiad mnie zalał", "leak"],
    ["Nadpłata za ogrzewanie", "fees"],
    ["Brak ciepłej wody", "heating"],
    ["Zimne kaloryfery", "heating"],
    ["Montaż klimatyzacji na balkonie", "consent"],
    ["Dziura w chodniku", "pavement"],
    ["Śnieg i lód przed klatką", "pavement"],
    ["Przekształcenie prawa do lokalu we własność", "ownership"],
    ["Szczury w piwnicy", "pests"],
    ["Zerwana barierka na schodach", "structure"],
    ["Winda nie działa", "equipment"],
    ["Hałas u sąsiada w nocy", "noise"],
    ["Kałuża w piwnicy", "leak"],
    ["Śmieci nie wywiezione", "waste"],
    ["Przepełniona altana śmietnikowa", "waste"],
    ["Porzucony wrak na parkingu", "vehicle"],
    ["Rozbita szyba na klatce", "doors"],
    ["Zepsute drzwi wejściowe do klatki", "doors"],
    ["Winda: drzwi się nie domykają", "equipment"],
    ["Zgoda na wymianę okien", "consent"],
    ["Plac zabaw, urwana huśtawka", "playground"],
    ["Koszty nieruchomości", "funds"],
    ["Brudna klatka schodowa", "cleaning"],
    ["Coś innego", "other"],
  ])("%s → %s", (title, key) => expect(guessTopic(title).key).toBe(key));

  it("sees a danger in the words, not only in the topic", () => {
    const t = topicByKey("structure")!;
    expect(guessUrgent(t, "Zerwana barierka na schodach")).toBe(true);
    expect(guessUrgent(topicByKey("cleaning")!, "Brudna klatka")).toBe(false);
  });

  it("finds the cooperative's paragraph about this very problem", () => {
    const db = emptyDb();
    addRules(db, "Regulamin", RULES);
    const first = (title: string) => ownRules(db.rules, guessTopic(title), title)[0]?.cite;
    expect(first("Winda nie działa")).toBe("Regulamin § 2");
    expect(first("Zimne kaloryfery")).toBe("Regulamin § 3");
    expect(first("Nadpłata za ogrzewanie")).toBe("Regulamin § 4");
    // A word from every paragraph does not outweigh the one that tells them apart.
    expect(searchRules(db.rules, "spółdzielnia wnioski winda")[0].ref).toBe("§ 2");
    expect(pointSupport(db.rules, topicByKey("equipment")!, "Awaria windy").map((x) => x.cite)).toContain("Regulamin § 2");
  });
});

describe("rules for a point", () => {
  const db = emptyDb();
  const filler = Array.from({ length: 20 }, (_, i) => `§ ${i + 10}. Postanowienie porządkowe numer ${i}.`).join("\n");
  addRules(db, "Regulamin wody", `§ 1. Odczyt wodomierzy wykonuje osoba upoważniona, w obecności lokatora.\n§ 2. Ekspertyzę wodomierza zleca Spółdzielnia na wniosek lokatora, a jej koszt pokrywa strona, której racji nie potwierdzono.\n${filler}`);
  const cites = (point: string) => pointSupport(db.rules, topicByKey("vehicle")!, point).map((x) => x.cite);

  it("offers the paragraph about the point", () => expect(cites("Koszt ekspertyzy wodomierza")).toEqual(["Regulamin wody § 2"]));

  it("offers nothing when a paragraph shares only a passing word", () => {
    expect(cites("Kto wykonał oględziny pojazdu")).toEqual([]);
    expect(cites("Dlaczego nie ma odpowiedzi")).toEqual([]);
    expect(ownRules(db.rules, topicByKey("vehicle")!, "Wrak na parkingu, osoba nieznana")).toEqual([]);
  });
});

describe("a reply letter says only what is known", () => {
  it("tells a refusal from a skipped point and from a promise without a date", () => {
    const { db, c } = answered();
    const { body } = replyLetter(db, c, TODAY, { variant: "missing" });
    expect(body).toContain("1. Naprawa windy: Spółdzielnia odmówiła.");
    expect(body).toContain("2. Protokół z przeglądu: pismo pomija ten punkt.");
    expect(body).toContain("3. Termin prac: z pisma nie wynika, że sprawę załatwiono.");
    expect(body).toContain("4. Kto odpowiada: punkt pozostaje niezałatwiony.");
    expect(body).not.toMatch(/brak odpowiedzi|bez odpowiedzi/i);
  });

  it("does not offer the whole time for the answer again, only what I set", () => {
    const { db, c } = answered();
    const l = replyLetter(db, c, TODAY, { variant: "missing" });
    expect(l.body).toContain("bez zbędnej zwłoki. Termin na pełną odpowiedź upłynął 1 października 2026 r.");
    expect(l.body).not.toContain("30 dni");
    expect(l.replyDays).toBeUndefined();
    const own = replyLetter(db, c, TODAY, { variant: "missing", days: 14 });
    expect(own.body).toContain("w terminie 14 dni od otrzymania");
    const d = ops.addDraft(db, c.id, own.title, own.body, own);
    expect(presend(db, c, d, TODAY).map((x) => x.text)).toContain("Adresat: Zarząd. Termin odpowiedzi wyznaczony w piśmie: 14 dni.");
    const { deadline } = ops.sendDraft(db, c.id, d.id, { date: "2026-10-20" });
    expect(deadline).toMatchObject({ due: "2026-11-03", basis: "letter" });
    // An organ's time comes from the statute.
    expect(replyLetter(db, c, TODAY, { variant: "council", days: 7 }).replyDays).toBeUndefined();
  });

  it("cites the provisions of a confirmed topic, and those approved for a point", () => {
    const { db, c } = answered();
    addRules(db, "Prawo budowlane", "Art. 5. 1. Projekt.\n2. Stan techniczny.\nArt. 61. Właściciel:\n1) utrzymuje;\n2) zapewnia.\nArt. 62. 1. Kontrole:\n1) co rok;\n2) co 5 lat.\nArt. 70. 1. Usuwa się uszkodzenia.", "law", "DU/1994/414");
    expect(caseSupport(db, c)).toEqual([]);
    ops.updateCase(db, c.id, { topic: "equipment" });
    const cites = caseSupport(db, c);
    expect(cites.length).toBeGreaterThan(0);
    const { body } = replyLetter(db, c, TODAY, { variant: "missing", pointBasis: { 1: ["Regulamin § 2"] } });
    expect(body).toContain(cites[0].cite);
    expect(body).toMatch(/2\. Protokół z przeglądu: .* Podstawa: Regulamin § 2\./);
    expect(checkCitations(cites.map((x) => x.cite).join("\n"), db.rules).every((x) => x.status === "ok")).toBe(true);
  });

  it("is signed by the member when only a member may write", () => {
    const { db, c, jan, ewa } = answered();
    expect(bestSender(db, c)).toBe(ewa.id);
    expect(replyLetter(db, c, TODAY, { variant: "missing" }).body).toContain("Działam na podstawie pełnomocnictwa. Członek Spółdzielni, którego reprezentuję: Jan Testowy.");
    const found = answered("admin", { issues: [{ text: "Wniosek składa członek, a nie pełnomocnik", source: "Regulamin § 9" }] });
    expect(memberNeeded(found.db, found.c)).toBe("Regulamin § 9");
    expect(bestSender(found.db, found.c)).toBe(found.jan.id);
    expect(presend(found.db, found.c, ops.addDraft(found.db, 1, "x", "y", { kind: "letter", addressee: "board", senderId: found.ewa.id }), TODAY).map((x) => x.text).join()).toContain("tylko członek (Regulamin § 9)");
    ops.setFilingRule(db, { category: "defect", memberOnly: true, source: "Regulamin § 4" });
    expect(bestSender(db, c)).toBe(jan.id);
  });
});

describe("answers to the usual excuses", () => {
  it("recognises them, and writes only about the chosen ones", () => {
    const { db, c, event } = answered();
    expect(excusesIn(event)).toEqual([{ key: "no_money", saved: false }, { key: "admin_signed", saved: false }]);
    expect(excusesIn(undefined)).toEqual([]);
    expect(replyLetter(db, c, TODAY, { variant: "missing" }).body).not.toContain("brak środków");
    const l = replyLetter(db, c, TODAY, { variant: "missing", excuses: ["no_money"] });
    expect(l.body).toContain("Odnoszę się do argumentów Spółdzielni:\n- Powołanie się na brak środków");
    expect(l.body).toContain("salda funduszu remontowego");
    event.analysis!.excuses = ["in_progress"];
    expect(excusesIn(event)[0]).toEqual({ key: "in_progress", saved: true });
    expect(replyLetter(db, c, TODAY, { variant: "council" }).body).toContain("bez dat nie pozwala sprawdzić");
  });

  it("cites a provision only from the database, and says when the cooperative is right", () => {
    const { db, c } = answered();
    const x = EXCUSES.find((e) => e.key === "admin_signed")!;
    expect(excuseSupport(x, "defect", db)).toEqual([]);
    addRules(db, "Prawo spółdzielcze", "Art. 18. § 1. Prawa.\n§ 3. Odmowa na piśmie.\nArt. 48. § 1. Zarząd kieruje działalnością.\n§ 2. Decyzje.", "law", "DU/1982/210");
    expect(excuseSupport(x, "defect", db)).toMatchObject([{ claim: expect.stringContaining("reprezentuje ją na zewnątrz") }]);
    const gdpr = EXCUSES.find((e) => e.key === "gdpr")!;
    expect(excuseSupport(gdpr, "defect", db)).toEqual([]); // about documents only
    expect(excuseCaution("use_form", db, c)).toBeUndefined();
    ops.setFilingRule(db, { category: "defect", form: "wzór nr 1", source: "Regulamin § 4" });
    expect(excuseCaution("use_form", db, c)).toContain("wzór nr 1 (Regulamin § 4)");
  });
});

describe("one way up", () => {
  const variantOf = (db: Db, c: Db["cases"][number]) => ladder(db, c, TODAY).steps.find((s) => s.variant)?.variant;
  it("gives the same next organ in the ladder and in the suggestions", () => {
    for (const [signer, next] of [["admin", "board"], ["board", "council"], ["council", "assembly"], [undefined, "council"]] as const) {
      const { db, c, event } = answered(signer);
      if (!signer) event.analysis!.formal = undefined;
      expect(nextRung(c)).toBe(next);
      expect(variantOf(db, c)).toBe(next);
      expect(suggestedVariants(c, TODAY)).toContain(next);
    }
  });

  it("goes to the Supervisory Board when the Board was asked twice and the administration answered again", () => {
    const { db, c } = answered();
    ops.addEvent(db, c.id, { date: "2026-09-20", kind: "letter", addressee: "board" });
    const { event } = ops.addEvent(db, c.id, { date: "2026-10-01", kind: "response" });
    ops.saveAnalysis(db, c.id, event.id, { summary: "Bez zmian.", formal: { signer: "admin" } });
    expect(nextRung(c)).toBe("council");
  });

  it("waits for a promise by default, but not in an urgent case", () => {
    const { db, c } = answered();
    ops.addDeadline(db, c.id, { party: "coop", label: "naprawa", due: "2026-11-30", basis: "letter" }, TODAY);
    const step = () => nextStep(c, caseStatus(c, TODAY))!;
    expect(step().primary.type).toBe("accept");
    expect(step().text).toContain("naprawa, do 30 lis 2026");
    ops.updateCase(db, c.id, { urgent: true });
    expect(step().primary).toMatchObject({ type: "compose", variant: "missing" });
  });

  it("turns my own task into a letter that settles it", () => {
    const { db, c, event } = answered();
    ops.updateEvent(db, c.id, event.id, { accepted: true });
    const { id } = ops.addDeadline(db, c.id, { party: "me", label: "Zapytać o wynik przeglądu", due: "2026-10-22", basis: "manual" }, TODAY);
    expect(nextStep(c, caseStatus(c, TODAY))).toMatchObject({ primary: { type: "compose", variant: "inquiry" }, secondary: { type: "done", deadlineId: id } });
    const l = replyLetter(db, c, TODAY, { variant: "inquiry" });
    expect(l.body).toContain("Pytam o wynik przeglądu.");
    // The points left open go in the same letter, and can be left out.
    expect(l.body).toContain("otwarte pozostają też sprawy:\n1. Naprawa windy: Spółdzielnia odmówiła.");
    expect(l.body).toContain("odpowiedź na piśmie na każdy z powyższych punktów");
    expect(replyLetter(db, c, TODAY, { variant: "inquiry", points: [] }).body).not.toContain("otwarte pozostają");
    expect(l.meets).toBe(id);
    const d = ops.addDraft(db, c.id, l.title, l.body, l);
    expect(nextStep(c, caseStatus(c, TODAY))!.primary).toEqual({ type: "open-draft", label: "Otwórz projekt", draftId: d.id });
    ops.sendDraft(db, c.id, d.id, { date: TODAY });
    expect(c.deadlines.find((x) => x.id === id)).toMatchObject({ doneAt: TODAY });
    expect(() => ops.updateDraft(db, c.id, d.id, { meets: "brak" })).toThrow();
  });
});

describe("older cases", () => {
  it("proposes what is missing and saves only what was approved", () => {
    const db = emptyDb();
    ops.setOrganRule(db, "board", { appeal: { days: 14, source: "Statut § 14" } });
    const c = ops.createCase(db, { title: "Winda stoi", category: "defect" });
    const { event: sent } = ops.addEvent(db, c.id, { date: "2026-09-01", kind: "submitted", title: "Wniosek do Zarządu", replyDeadline: null });
    const { event } = ops.addEvent(db, c.id, { date: "2026-09-10", kind: "response", title: "Odmowa" });
    ops.saveAnalysis(db, c.id, event.id, { summary: "Zarząd odmawia. Pismo podpisał Zarząd.", points: [{ point: "Naprawa", answered: "no", note: "odmowa bez podstawy" }, { point: "Protokół", answered: "no" }, { point: "Data", answered: "partly", note: "bez daty" }] });
    const m = missingData(c);
    expect(missingNames(m)).toContain("temat");
    expect(missingNames({ letters: [], count: 0 })).toEqual([]);
    expect(m).toMatchObject({ topic: "equipment", letters: [{ guess: "board" }], reply: { signer: { guess: "board" }, decision: { guess: "refused" }, points: [{ guess: "refused" }, { guess: "skipped" }, { guess: "undone" }] }, count: 7 });
    expect(caseText(c, TODAY, db)).toContain("⚑ Brakuje danych");
    expect(c.topic).toBeUndefined();

    ops.completeCase(db, c.id, { topic: "equipment", addressees: { [sent.id]: "board" }, reply: { eventId: event.id, signer: "board", decision: "refused", gaps: { 0: "refused", 1: "skipped", 2: "undone" } } }, TODAY);
    expect(missingData(c).count).toBe(0);
    // My time to appeal ran out long ago: no deadline that is late from the start.
    expect(c.deadlines.filter((d) => d.appeal)).toEqual([]);
    ops.completeCase(db, c.id, { reply: { eventId: event.id, decision: "refused" } }, "2026-09-12");
    expect(c.deadlines.filter((d) => d.appeal)).toMatchObject([{ due: "2026-09-24" }]);
  });

  it("asks once whether an older case is urgent", () => {
    const db = emptyDb();
    const c = ops.createCase(db, { title: "Przepalona oprawa", category: "defect", topic: "electric" });
    expect(missingData(c)).toMatchObject({ urgent: true, count: 1 });
    expect(caseText(c, TODAY, db)).toContain("czy sprawa jest pilna");
    ops.completeCase(db, c.id, { urgent: false }, TODAY);
    expect(missingData(c).count).toBe(0);
    ops.completeCase(db, c.id, { urgent: true }, TODAY);
    expect(c.urgent).toBe(true);
    expect(missingData(ops.createCase(db, { title: "Brudna klatka", category: "complaint", topic: "cleaning" })).count).toBe(0);
  });

  it("saves nothing when a part is wrong", () => {
    const { db, c, event } = answered();
    expect(() => ops.completeCase(db, c.id, { topic: "equipment", addressees: { [event.id]: "board" } }, TODAY)).toThrow("Adresata");
    expect(() => ops.completeCase(db, c.id, { topic: "equipment", addressees: { [c.events[0].id]: "external" } }, TODAY)).toThrow("organu");
    expect(() => ops.completeCase(db, c.id, { topic: "equipment", reply: { eventId: c.events[0].id } }, TODAY)).toThrow("analizy");
    expect(c.topic).toBeUndefined();
  });
});

describe("copies of a letter (DW)", () => {
  it("names them in the letter, the e-mail and on the timeline, and keeps one deadline", () => {
    const { db, c } = answered();
    const l = replyLetter(db, c, TODAY, { variant: "missing", cc: ["admin", "board", "admin"] });
    expect(l).toMatchObject({ addressee: "board", cc: ["admin"] });
    expect(l.body.endsWith("\n\nDo wiadomości: Administracja osiedla")).toBe(true);
    const d = ops.addDraft(db, c.id, l.title, l.body, l);
    expect(d.body.match(/Do wiadomości/g)).toHaveLength(1);
    expect(ccEmails(db, d)).toEqual(["adm@example.org"]);
    const eml = letterEml({ to: emailOf(db, d), cc: ccEmails(db, d), subject: "x", body: d.body, date: TODAY, pdf: new Uint8Array([1]), name: "x.pdf" });
    expect(parseEml(Buffer.from(eml)).recipients).toMatchObject([{ email: "sm@example.org", kind: "to" }, { email: "adm@example.org", kind: "cc" }]);
    expect(presend(db, c, d, TODAY).map((x) => x.text)).toContain("Do wiadomości: Administracja osiedla. Termin odpowiedzi liczy się tylko dla adresata.");

    // Written to the copied organ instead: it is no longer a copy.
    ops.updateDraft(db, c.id, d.id, { addressee: "admin" });
    expect(d.cc).toBeUndefined();
    expect(d.body).not.toContain("Do wiadomości");
    ops.updateDraft(db, c.id, d.id, { cc: ["board", "council"] });
    expect(ccEmails(db, d)).toEqual(["sm@example.org"]); // both organs read one mailbox
    expect(() => ops.updateDraft(db, c.id, d.id, { cc: ["external"] })).toThrow("organ spółdzielni");

    const before = c.deadlines.length;
    const { event } = ops.sendDraft(db, c.id, d.id, { date: TODAY });
    expect(event.cc).toEqual(["board", "council"]);
    expect(c.deadlines.length - before).toBeLessThanOrEqual(1);
    expect(caseText(c, TODAY, db)).toContain("do wiadomości: Zarząd, Rada Nadzorcza");
    // The next letter goes to the same readers unless told otherwise.
    expect(replyLetter(db, c, TODAY, { variant: "inquiry" }).cc).toEqual(["board", "council"]);
    expect(replyLetter(db, c, TODAY, { variant: "inquiry", cc: [] }).cc).toBeUndefined();
  });
});

describe("one letter for several cases", () => {
  it("numbers the points through, and goes on every timeline", () => {
    const { db, c, event } = answered();
    const o = ops.createCase(db, { title: "Domofon", category: "defect" });
    ops.addEvent(db, o.id, { date: "2026-09-01", kind: "submitted", addressee: "board" });
    expect(jointCases(db, c)).toEqual([]);
    const { event: copy } = ops.shareEvent(db, c.id, event.id, o.id);
    ops.saveAnalysis(db, o.id, copy.id, { summary: "Nic o domofonie.", points: [{ point: "Naprawa domofonu", answered: "no", gap: "skipped" }] });
    expect(jointCases(db, c).map((x) => x.id)).toEqual([o.id]);
    const l = replyLetter(db, c, TODAY, { variant: "missing", also: [o], days: 14 });
    expect(l.title).toBe("Uzupełnienie odpowiedzi: Winda stoi / Domofon");
    expect(l.body).toContain("Sprawa „Domofon”:\n5. Naprawa domofonu:");
    const d = ops.addDraft(db, c.id, l.title, l.body, l);
    expect(() => ops.updateDraft(db, c.id, d.id, { also: [99] })).toThrow();
    ops.sendDraft(db, c.id, d.id, { date: TODAY });
    expect(o.events.at(-1)).toMatchObject({ kind: "reminder", date: TODAY });
    expect(o.deadlines.find((x) => x.fromEventId === o.events.at(-1)!.id)).toMatchObject({ due: "2026-11-03" });
    expect(unproven(c).at(-1)?.id).toBe(c.events.at(-1)!.id);
    expect(unproven(o).some((e) => e.id === o.events.at(-1)!.id)).toBe(false); // asked about in the first case
    ops.deleteCase(db, o.id);
    expect(d.also).toBeUndefined();
  });
});

describe("proof of delivery", () => {
  it("is missing until a file is added or I say I have it", () => {
    const { db } = answered();
    const c = ops.createCase(db, { title: "Drzwi", category: "defect" });
    const photo: FileRef = { id: "photo001", name: "a.jpg", mime: "image/jpeg", size: 1 };
    const d = ops.addDraft(db, c.id, "Pismo", "Treść", { files: [photo] });
    const { event } = ops.sendDraft(db, c.id, d.id, { date: TODAY });
    expect(unproven(c)).toHaveLength(1); // the enclosed photo is no proof
    expect(nextStep(c, caseStatus(c, TODAY))!.text).toContain("Brak potwierdzenia złożenia");
    ops.updateEvent(db, c.id, event.id, { proof: true });
    expect(unproven(c)).toEqual([]);
  });
});

describe("the cooperative's own form", () => {
  const template = "WNIOSEK\n{nadawca}, {adres}\nDotyczy: {sprawa}\n{żądania}\n{data}\n{czas}";
  it("is filled in, with gaps where data is missing", () => {
    expect(fillTemplate(template, { nadawca: "Jan", żądania: "1. a" })).toBe("WNIOSEK\nJan, [adres i kontakt]\nDotyczy: [czego dotyczy]\n1. a\n{data}\n{czas}");
    expect(unknownFields(template)).toEqual(["czas"]);
  });

  it("is used for letters of its category", () => {
    const { db, c, jan } = answered();
    expect(() => replyLetter(db, c, TODAY, { variant: "form" })).toThrow("wzoru");
    expect(() => ops.setFilingRule(db, { category: "defect", template, source: "§ 4" })).toThrow("{czas}");
    ops.setFilingRule(db, { category: "defect", template: template.replace("\n{czas}", ""), source: "§ 4" });
    ops.setFilingRule(db, { category: "defect", memberOnly: true, source: "§ 4" }); // the text of the form stays
    expect(replyLetter(db, c, TODAY, { variant: "form" }).body).toBe("WNIOSEK\nJan Testowy, ul. Prosta 2/3\nDotyczy: Winda stoi\n1. Naprawa windy\n2. Protokół z przeglądu\n3. Termin prac\n4. Kto odpowiada\n{data}");
    expect(firstLetter(db, { title: "X", category: "defect", addressee: "board", senderId: jan.id, facts: "", demands: ["naprawę"], support: [] }).body).toContain("WNIOSEK\nJan Testowy");
    ops.setFilingRule(db, { category: "defect", template: "", source: "" });
    expect(db.filingRules).toEqual([]);
  });
});

describe("before sending", () => {
  it("finds dotted blanks, but not the line to sign on", () => {
    const { db, c } = answered();
    const check = (body: string) => presend(db, c, ops.addDraft(db, 1, "x", body), TODAY).map((x) => x.text).join("\n");
    expect(check("Miasto, dnia ........ r.\ne-mail: ______")).toContain("Wypełnij wykropkowane miejsca: „Miasto, dnia …”, „e-mail: …”");
    expect(check("Z poważaniem\n..............\n(podpis)")).not.toContain("wykropkowane");
  });

  it("follows a document through a list of paragraphs", () => {
    const db = emptyDb();
    addRules(db, "Regulamin napraw", "§ 2. 1. Tekst.\n2. Drugi.\n§ 6. 1. Tekst.\n5. Piąty.");
    addRules(db, "Regulamin parkingów", "§ 2. 1. Tekst.\n§ 6. 1. Tekst.");
    const docs = (body: string) => checkCitations(body, db.rules).map((x) => x.docTitle);
    expect(docs("Regulamin napraw § 2 ust. 1, § 6 ust. 5.")).toEqual(["Regulamin napraw", "Regulamin napraw"]);
    expect(docs("Na podstawie § 2 ust. 1 Regulaminu napraw wnoszę o naprawę.\n\nTermin podaje § 6 ust. 1 Regulaminu.")).toEqual(["Regulamin napraw", "Regulamin napraw"]);
  });
});

describe("the package to send", () => {
  it("adds the earlier letters and a chronology only for those who do not know the case", async () => {
    const { db, c } = answered("board");
    const word: FileRef = { id: "word0001", name: "plan.docx", mime: "application/vnd.openxmlformats-officedocument.wordprocessingml.document", size: 1 };
    const scan: FileRef = { id: "scan0001", name: "skan.pdf", mime: "application/pdf", size: 1 };
    c.events[1].files.push(scan);
    ops.addEvent(db, c.id, { date: "2026-09-12", kind: "note", title: "TAJNA notatka" });
    ops.addDeadline(db, c.id, { party: "me", label: "TAJNY termin", due: "2026-12-01", basis: "manual" }, TODAY);
    c.events[1].analysis!.issues = [{ text: "TAJNE zastrzeżenie" }];
    c.events[1].analysis!.points![0].note = "TAJNY komentarz";
    const toBoard = ops.addDraft(db, c.id, "Pismo", "Treść", { kind: "letter", addressee: "board", files: [word] });
    expect(packagePlan(db, c, toBoard)).toEqual({ files: [], apart: [word], chronologies: [] });
    const complaint = ops.addDraft(db, c.id, "Skarga", "SKARGA\n\nSzanowni Państwo, żółć", { kind: "appeal", files: [word] });
    expect(packagePlan(db, c, complaint)).toMatchObject({ files: [scan], apart: [word], chronologies: [{ id: c.id }] });
    const text = chronology(c, db, TODAY).map((l) => l.text).join("\n");
    expect(text).toContain("Winda stoi");
    expect(text).not.toMatch(/TAJN/);
    // The scan is not on disk here: it is named as enclosed on its own, and the letter still comes out.
    const pdf = await packagePdf(db, c, complaint, TODAY);
    const got = (await pdfText(pdf)).join("\n");
    for (const x of ["SKARGA", "żółć", "plan.docx", "skan.pdf"]) expect(got).toContain(x);
    expect(got).not.toMatch(/TAJN/);
  });

  it("makes an unsent e-mail with a safe header", () => {
    const { db, c } = answered();
    const d = ops.addDraft(db, c.id, "Zażalenie\r\nBcc: x@example.org na długie milczenie Spółdzielni w sprawie windy", "Szanowni Państwo, {data}", { kind: "letter", addressee: "admin" });
    expect(emailOf(db, d)).toBe("adm@example.org");
    expect(emailOf(db, { ...d, addressee: "board" })).toBe("sm@example.org");
    expect(emailOf(db, { ...d, addressee: "external" })).toBeUndefined();
    const eml = letterEml({ to: "adm@example.org", subject: d.title, body: d.body, date: TODAY, pdf: new TextEncoder().encode("%PDF-1.4"), name: "żółć.pdf" });
    const head = eml.slice(0, eml.indexOf("\r\n\r\n"));
    expect(head).toContain("X-Unsent: 1");
    expect(head).not.toMatch(/^Bcc:/m);
    const m = parseEml(new TextEncoder().encode(eml));
    expect(m.subject).toContain("Zażalenie Bcc: x@example.org na długie milczenie");
    expect(m.body).toContain("20 października 2026 r.");
    expect(m.attachments).toHaveLength(1);
    expect(letterEml({ to: "a@b.pl\r\nBcc: x@y.pl", subject: "x", body: "", date: TODAY, pdf: new Uint8Array(), name: "a.pdf" })).not.toContain("To:");
  });
});
