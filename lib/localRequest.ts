const LOCAL_HOSTS = new Set(["localhost", "127.0.0.1", "[::1]"]);

/**
 * Whether a request may reach Cerber. It must be addressed to this computer, which defeats DNS rebinding (another
 * site's name pointed at 127.0.0.1), and a change must come from Cerber's own pages: any page open in the browser can
 * send a form to 127.0.0.1. Reading from a link stays possible.
 */
export function localRequest(method: string, headers: Headers): boolean {
  const host = (headers.get("host") ?? "").toLowerCase();
  if (!LOCAL_HOSTS.has(host.replace(/:\d+$/, ""))) return false;
  if (method === "GET" || method === "HEAD") return true;
  const site = headers.get("sec-fetch-site");
  if (site && site !== "same-origin") return false;
  const origin = headers.get("origin");
  return !origin || origin === `http://${host}`;
}
