import { afterEach, describe, expect, it, vi } from "vitest";
import { PB } from "../laws.fixture";
import { withTempDataDir } from "../testUtils";
import { readDb } from "./db";
import { fetchLaw, importLaw } from "./lawFetch";
import * as pdf from "./pdf";

withTempDataDir();
afterEach(() => vi.restoreAllMocks());

const ref = (id: string, date?: string) => ({ id, date });
function api(text = "DU/2026/524", extra: object = {}) {
  vi.spyOn(pdf, "pdfText").mockResolvedValue([PB]);
  return vi.spyOn(globalThis, "fetch").mockImplementation(async (url) => {
    const path = String(url).replace("https://api.sejm.gov.pl/eli/acts/", "");
    if (path === "DU/1994/414")
      return Response.json({
        title: "Ustawa z dnia 7 lipca 1994 r. - Prawo budowlane.",
        announcementDate: "1994-08-25",
        references: { "Inf. o tekście jednolitym": [ref("DU/2025/418"), ref(text), ref("DU/2026/99")], "Akty zmieniające": [ref("DU/2020/1", "2020-01-01"), ref("DU/2026/600", "2026-09-01")] },
        ...extra,
      });
    if (path === text) return Response.json({ title: "Obwieszczenie", announcementDate: "2026-04-20" });
    if (path === `${text}/text.pdf`) return new Response(new Uint8Array([1]));
    return new Response("nope", { status: 404 });
  });
}

describe("acts from the Sejm's API", () => {
  it("takes the newest consolidated text, the chosen articles and the later amendments", async () => {
    api();
    const l = await fetchLaw("pb", { articles: ["62", "art. 62a", "999"] });
    expect(l.sections.map((s) => s.ref)).toEqual(["Art. 62", "Art. 62a"]);
    expect(l.missing).toEqual(["art999"]);
    expect(l.law).toMatchObject({ act: "DU/1994/414", text: "DU/2026/524", date: "2026-04-20", partial: true, amendedBy: [{ act: "DU/2026/600", date: "2026-09-01" }] });
    expect((await fetchLaw("DU/1994/414", { all: true })).law.partial).toBeUndefined();
  });

  it("keeps the articles it has when others are added or the text changes", async () => {
    api();
    await importLaw("pb", ["1"]);
    const again = await importLaw("pb");
    expect(again.updated).toBe(false);
    expect(again.doc.sections.map((s) => s.ref)).toEqual(["Art. 1", "Art. 5", "Art. 61", "Art. 62", "Art. 62a", "Art. 70"]);
    api("DU/2027/5");
    expect((await importLaw("pb", ["62"])).updated).toBe(true);
    const db = await readDb();
    expect(db.rules).toHaveLength(1);
    expect(db.rules[0].sections.map((s) => s.ref)).toContain("Art. 1");
  });

  it("says what went wrong", async () => {
    await expect(fetchLaw("xyz")).rejects.toThrow("Nieznana ustawa");
    api(undefined, { inForce: "NOT_IN_FORCE" });
    await expect(fetchLaw("pb")).rejects.toThrow("nie obowiązuje");
    await expect(fetchLaw("DU/1900/1")).rejects.toThrow("404");
    vi.spyOn(globalThis, "fetch").mockRejectedValue(new Error("offline"));
    await expect(fetchLaw("pb")).rejects.toThrow("połączyć");
  });
});
