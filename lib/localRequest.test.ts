import { describe, expect, it } from "vitest";
import { localRequest } from "./localRequest";

const ask = (method: string, headers: Record<string, string>) => localRequest(method, new Headers(headers));
const host = "127.0.0.1:3200";

describe("localRequest", () => {
  it("lets the app read and change its data", () => {
    for (const h of [host, "localhost:3200", "[::1]:3200", "localhost"]) {
      expect(ask("GET", { host: h })).toBe(true);
      expect(ask("POST", { host: h, origin: `http://${h}`, "sec-fetch-site": "same-origin" })).toBe(true);
    }
  });

  it("refuses another name pointed at this computer", () => {
    for (const h of ["evil.example:3200", "127.0.0.1.evil.example", "localhost.evil.example:3200", "192.168.0.5:3200", ""]) {
      expect(ask("GET", { host: h })).toBe(false);
      expect(ask("POST", { host: h, origin: `http://${h}`, "sec-fetch-site": "same-origin" })).toBe(false);
    }
  });

  it("refuses changes sent by other pages", () => {
    expect(ask("POST", { host, "sec-fetch-site": "cross-site" })).toBe(false);
    expect(ask("DELETE", { host, "sec-fetch-site": "same-site" })).toBe(false);
    expect(ask("POST", { host, origin: "https://evil.example" })).toBe(false);
    expect(ask("POST", { host, origin: "http://127.0.0.1:3000" })).toBe(false);
    expect(ask("POST", { host, origin: "null" })).toBe(false);
  });

  it("opens links from other places", () => {
    expect(ask("GET", { host, "sec-fetch-site": "cross-site" })).toBe(true);
  });
});
