import { afterEach, expect, it, vi } from "vitest";
import { action, loadState } from "./api";

afterEach(() => vi.unstubAllGlobals());

it("says in Polish that Cerber does not answer", async () => {
  vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new TypeError("Failed to fetch")));
  await expect(loadState()).rejects.toThrow("Brak połączenia z Cerberem");
  await expect(action("deleteCase", { caseId: 1 })).rejects.toThrow("Brak połączenia z Cerberem");
});

it("passes on the server's own message", async () => {
  vi.stubGlobal("fetch", vi.fn().mockResolvedValue(Response.json({ error: "Nie ma sprawy #9." }, { status: 404 })));
  await expect(action("deleteCase", { caseId: 9 })).rejects.toThrow("Nie ma sprawy #9.");
});
