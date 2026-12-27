/** Saved e-mails (.eml: Gmail "Pobierz wiadomość", Thunderbird, new Outlook) in the shape of msg.ts. Plain MIME, no dependencies. */
import { OpError } from "../errors";
import { htmlToText, type MsgAttachment, type MsgMail, type MsgRecipient } from "./msg";

interface Part {
  headers: Record<string, string>;
  body: string;
}

const MAX_DEPTH = 20;

function splitHead(raw: string): Part {
  const m = /\r?\n\r?\n/.exec(raw);
  const head = m ? raw.slice(0, m.index) : raw;
  const headers: Record<string, string> = {};
  for (const line of head.replace(/\r?\n[ \t]+/g, " ").split(/\r?\n/)) {
    const i = line.indexOf(":");
    if (i > 0) headers[line.slice(0, i).trim().toLowerCase()] ??= line.slice(i + 1).trim();
  }
  return { headers, body: m ? raw.slice(m.index + m[0].length) : "" };
}

const latin1 = (s: string) => new Uint8Array(Buffer.from(s, "latin1"));

function decode(bytes: Uint8Array, charset = "utf-8"): string {
  try {
    return new TextDecoder(charset.toLowerCase()).decode(bytes);
  } catch {
    return new TextDecoder().decode(bytes);
  }
}

const quoted = (s: string) => latin1(s.replace(/[ \t]*=\r?\n/g, "").replace(/=([0-9A-Fa-f]{2})/g, (_, h: string) => String.fromCharCode(parseInt(h, 16))));
const base64 = (s: string) => new Uint8Array(Buffer.from(s.replace(/\s+/g, ""), "base64"));

/** "=?UTF-8?B?…?=" in headers; raw 8-bit headers are taken as UTF-8. */
function header(v: string | undefined): string | undefined {
  if (!v) return undefined;
  const raw = /[\x80-\xff]/.test(v) ? decode(latin1(v)) : v;
  return (
    raw
      .replace(/\?=\s+=\?/g, "?==?")
      .replace(/=\?([^?*]+)(?:\*[^?]*)?\?([BbQq])\?([^?]*)\?=/g, (_, cs: string, enc: string, data: string) => decode(enc.toUpperCase() === "B" ? base64(data) : quoted(data.replace(/_/g, " ")), cs))
      .trim() || undefined
  );
}

/** A parameter of a header, also split or encoded as in RFC 2231 (name*0*=UTF-8''…). */
function param(h: string | undefined, name: string): string | undefined {
  if (!h) return undefined;
  const value = `(?:"((?:[^"\\\\]|\\\\.)*)"|([^;\\s]+))`;
  const simple = new RegExp(`(?:^|[;\\s])${name}=${value}`, "i").exec(h);
  const parts = [...h.matchAll(new RegExp(`(?:^|[;\\s])${name}\\*(\\d*)(\\*?)=${value}`, "gi"))].sort((a, b) => Number(a[1]) - Number(b[1]));
  if (parts.length) {
    const joined = parts.map((p) => p[3] ?? p[4]).join("");
    const m = /^([^']*)'[^']*'(.*)$/s.exec(joined);
    return m ? decode(latin1(m[2].replace(/%([0-9A-Fa-f]{2})/g, (_, x: string) => String.fromCharCode(parseInt(x, 16)))), m[1] || "utf-8") : joined;
  }
  return simple ? header((simple[1] ?? simple[2]).replace(/\\(.)/g, "$1")) : undefined;
}

function bytes(p: Part): Uint8Array {
  const enc = (p.headers["content-transfer-encoding"] ?? "").toLowerCase();
  return enc === "base64" ? base64(p.body) : enc === "quoted-printable" ? quoted(p.body) : latin1(p.body);
}

function walk(p: Part, out: { plain: string[]; html: string[]; attachments: MsgAttachment[] }, depth = 0) {
  const ct = p.headers["content-type"] ?? "text/plain";
  const type = ct.split(";")[0].trim().toLowerCase();
  if (type.startsWith("multipart/")) {
    const boundary = param(ct, "boundary");
    if (!boundary || depth > MAX_DEPTH) return;
    const mark = new RegExp(`(?:^|\\r?\\n)--${boundary.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(--)?[ \\t]*(?=\\r?\\n|$)`, "g");
    const marks = [...p.body.matchAll(mark)];
    marks.forEach((m, i) => {
      if (m[1]) return;
      walk(splitHead(p.body.slice(m.index + m[0].length, marks[i + 1]?.index ?? p.body.length).replace(/^\r?\n/, "")), out, depth + 1);
    });
    return;
  }
  const disposition = p.headers["content-disposition"];
  const name = param(disposition, "filename") ?? param(ct, "name");
  if (/^\s*attachment/i.test(disposition ?? "") || name || !type.startsWith("text/")) {
    const embedded = type === "message/rfc822";
    out.attachments.push({
      name: name ?? (embedded ? (header(splitHead(p.body.trimStart()).headers.subject) ?? "wiadomość") : "załącznik"),
      mime: type,
      data: embedded ? undefined : bytes(p),
      embedded: embedded || undefined,
      inline: !!p.headers["content-id"] || undefined,
    });
    return;
  }
  (type === "text/html" ? out.html : out.plain).push(decode(bytes(p), param(ct, "charset")));
}

/** `"Nowak, Jan" <jan@example.pl>, biuro@example.pl` */
function addresses(v: string | undefined, kind: MsgRecipient["kind"]): MsgRecipient[] {
  if (!v) return [];
  return (v.match(/(?:"(?:[^"\\]|\\.)*"|[^,"])+/g) ?? []).flatMap((x) => {
    const m = /^\s*(.*?)\s*<([^>]+)>\s*$/.exec(x);
    const email = (m ? m[2] : x).trim();
    if (!email) return [];
    return [{ name: (m && header(m[1].replace(/^"|"$/g, ""))) || undefined, email, kind }];
  });
}

export function parseEml(data: Uint8Array): MsgMail {
  const top = splitHead(Buffer.from(data).toString("latin1"));
  const h = top.headers;
  if (!h.from && !h.subject && !h["content-type"]) throw new OpError("To nie jest zapisany e-mail (.eml).");
  const out = { plain: [] as string[], html: [] as string[], attachments: [] as MsgAttachment[] };
  walk(top, out);
  const from = addresses(h.from, "to")[0];
  const time = Date.parse(h.date ?? "");
  const body = out.plain.join("\n\n").trim() || htmlToText(out.html.join("\n"));
  return {
    subject: header(h.subject),
    fromName: from?.name,
    fromEmail: from?.email,
    date: Number.isNaN(time) ? undefined : new Date(time).toISOString(),
    to: header(h.to),
    cc: header(h.cc),
    recipients: [...addresses(h.to, "to"), ...addresses(h.cc, "cc")],
    body: body.replace(/\r\n/g, "\n") || undefined,
    attachments: out.attachments,
  };
}
