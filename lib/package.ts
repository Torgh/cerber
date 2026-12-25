/** What goes out together with a letter, and the e-mail to send it with. */
import { organOf } from "./filing";
import { letterBody } from "./letters";
import { OUTGOING_KINDS, type Addressee, type Case, type Db, type Draft, type FileRef } from "./types";

export interface PackagePlan {
  /** Put into the PDF, in this order. */
  files: FileRef[];
  /** Cannot be turned into pages (a Word file): to be enclosed on their own. */
  apart: FileRef[];
  /** Cases whose chronology goes at the end. */
  chronologies: Case[];
}

const PRINTABLE = /^(application\/pdf|image\/|text\/|message\/rfc822|application\/vnd\.ms-outlook)/;

/**
 * A complaint goes to people who have not seen the case, so the earlier letters and a chronology go with it; the Board
 * and the administration have them already. Notes, calls and Claude's remarks are for the user and never included.
 */
export function packagePlan(db: Pick<Db, "cases">, c: Case, d: Draft): PackagePlan {
  const to = organOf(d.kind ?? "letter", d.addressee);
  const outsider = to === "council" || to === "assembly" || to === "external";
  const cases = [c, ...(d.also ?? []).flatMap((id) => db.cases.find((x) => x.id === id) ?? [])];
  const history = outsider ? cases.flatMap((x) => x.events.filter((e) => (OUTGOING_KINDS.includes(e.kind) || e.kind === "response") && e.id !== d.sentEventId).flatMap((e) => e.files).concat((x.costs ?? []).flatMap((y) => y.file ?? []))) : [];
  const seen = new Set<string>();
  const all = [...(d.files ?? []), ...history].filter((f) => !seen.has(f.id) && seen.add(f.id));
  return { files: all.filter((f) => PRINTABLE.test(f.mime)), apart: all.filter((f) => !PRINTABLE.test(f.mime)), chronologies: outsider ? cases : [] };
}

/** The address of the letter's addressee, when it is saved. */
export function emailOf(db: Pick<Db, "coop">, d: Draft): string | undefined {
  return organEmail(db, organOf(d.kind ?? "letter", d.addressee));
}

/** Addresses for the copies; an organ that shares the addressee's mailbox is named only in the letter. */
export function ccEmails(db: Pick<Db, "coop">, d: Draft): string[] {
  const to = emailOf(db, d)?.trim().toLowerCase();
  const all = (d.cc ?? []).flatMap((x) => organEmail(db, x)?.trim() || []);
  return all.filter((x, i) => x.toLowerCase() !== to && all.findIndex((y) => y.toLowerCase() === x.toLowerCase()) === i);
}

function organEmail(db: Pick<Db, "coop">, to: Addressee | undefined): string | undefined {
  if (!db.coop || to === "external") return undefined;
  return to === "admin" ? (db.coop.adminEmail ?? db.coop.email) : db.coop.email;
}

/** One bare address, safe to put in a header. */
export function validEmail(x: string): boolean {
  const [name, domain, ...more] = x.split("@");
  return !!name && !!domain && !more.length && !/[\s<>,;:"\\()[\]]/.test(x) && domain.includes(".") && domain.split(".").every(Boolean);
}

/** Changes with every edit of the draft: what the user confirmed is what goes out. */
export const draftVersion = (d: Draft) => `${d.editedAt ?? d.at}/${d.body.length}/${d.files?.map((f) => f.id).join(",") ?? ""}`;

const b64 = (data: Uint8Array | string) =>
  Buffer.from(data as string)
    .toString("base64")
    .replace(/.{76}/g, "$&\r\n");
/** A header in words of at most 75 characters, none of them cutting a letter in half (RFC 2047). */
function encodeHeader(s: string): string {
  const words: string[] = [];
  let cur = "";
  for (const ch of s.replace(/[\r\n]+/g, " ")) {
    if (new TextEncoder().encode(cur + ch).length > 42) {
      words.push(cur);
      cur = "";
    }
    cur += ch;
  }
  return [...words, cur].map((w) => `=?UTF-8?B?${Buffer.from(w).toString("base64")}?=`).join("\r\n ");
}

/** The letter as an e-mail: unsent (X-Unsent), for Outlook to open ready to look over, or with `sent` the message Cerber sends. */
export function letterEml(input: { to?: string; cc?: string[]; subject: string; body: string; date: string; pdf: Uint8Array; name: string; attachments?: { name: string; mime: string; data: Uint8Array }[]; sent?: { from: string; at: Date; id: string } }): string {
  const to = input.to?.trim();
  const cc = (input.cc ?? []).map((x) => x.trim()).filter(validEmail);
  const boundary = `cerber-${Buffer.from(input.pdf.slice(0, 64)).toString("hex").slice(-24)}-${input.pdf.byteLength}`;
  const attach = (name: string, mime: string, data: Uint8Array) => [`--${boundary}`, `Content-Type: ${/^[\w.+-]+\/[\w.+-]+$/.test(mime) ? mime : "application/octet-stream"}`, "Content-Transfer-Encoding: base64", `Content-Disposition: attachment; filename*=UTF-8''${encodeURIComponent(name)}`, "", b64(data)];
  return [
    ...(input.sent ? [`From: ${input.sent.from}`, `Date: ${input.sent.at.toUTCString().replace("GMT", "+0000")}`, `Message-ID: <${input.sent.id}>`] : []),
    ...(to && validEmail(to) ? [`To: ${to}`] : []),
    ...(cc.length ? [`Cc: ${cc.join(", ")}`] : []),
    `Subject: ${encodeHeader(input.subject)}`,
    ...(input.sent ? [] : ["X-Unsent: 1"]),
    "MIME-Version: 1.0",
    `Content-Type: multipart/mixed; boundary="${boundary}"`,
    "",
    `--${boundary}`,
    "Content-Type: text/plain; charset=utf-8",
    "Content-Transfer-Encoding: base64",
    "",
    b64(letterBody(input.body, input.date)),
    ...attach(input.name, "application/pdf", input.pdf),
    ...(input.attachments ?? []).flatMap((a) => attach(a.name, a.mime, a.data)),
    `--${boundary}--`,
    "",
  ].join("\r\n");
}
