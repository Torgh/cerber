import { NextRequest } from "next/server";
import { expect, it } from "vitest";
import { config, proxy } from "@/proxy";

const req = (host: string, method = "GET", headers: Record<string, string> = {}) => new NextRequest("http://127.0.0.1:3200/api/state", { method, headers: { host, ...headers } });

it("answers only requests addressed to this computer", () => {
  for (const host of ["127.0.0.1:3200", "localhost:3200", "LOCALHOST", "[::1]:3200"]) expect(proxy(req(host)).status, host).toBe(200);
  for (const host of ["evil.example", "evil.example:3200", "127.0.0.1.evil.example", ""]) expect(proxy(req(host)).status, host).toBe(403);
});

it("takes changes only from its own pages and says why in Polish", async () => {
  const host = "127.0.0.1:3200";
  expect(proxy(req(host, "POST", { origin: `http://${host}`, "sec-fetch-site": "same-origin" })).status).toBe(200);
  const refused = proxy(req(host, "POST", { origin: "http://127.0.0.1:3000", "sec-fetch-site": "same-site" }));
  expect(refused.status).toBe(403);
  expect((await refused.json()).error).toMatch(/tylko na tym komputerze/);
});

it("covers the pages as well as the API", () => {
  const covered = new RegExp(`^${config.matcher[0]}$`);
  for (const path of ["/", "/api/state", "/api/files/abc"]) expect(covered.test(path), path).toBe(true);
  for (const path of ["/icon.svg", "/icon-small.svg", "/_next/static/a.js"]) expect(covered.test(path), path).toBe(false);
});
