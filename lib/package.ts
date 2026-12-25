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
  const history = outsider ? cases.flatMap((x) => x.events.filter((e) => (OUTGOING_KINDS.includes(e.kind) || e.kind === "response") && e.id !== d.sentEventId).flatMap((e) => e.files)) : [];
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

/** An unsent e-mail (X-Unsent) that Outlook opens ready to look over and send. Cerber itself sends nothing. */
export function letterEml(input: { to?: string; cc?: string[]; subject: string; body: string; date: string; pdf: Uint8Array; name: string }): string {
  const valid = (x: string) => /^[^\s@<>,;:"]+@[^\s@<>,;:"]+$/.test(x);
  const to = input.to?.trim();
  const cc = (input.cc ?? []).map((x) => x.trim()).filter(valid);
  const boundary = `cerber-${Buffer.from(input.pdf.slice(0, 64)).toString("hex").slice(-24)}-${input.pdf.byteLength}`;
  return [
    ...(to && valid(to) ? [`To: ${to}`] : []),
    ...(cc.length ? [`Cc: ${cc.join(", ")}`] : []),
    `Subject: ${encodeHeader(input.subject)}`,
    "X-Unsent: 1",
    "MIME-Version: 1.0",
    `Content-Type: multipart/mixed; boundary="${boundary}"`,
    "",
    `--${boundary}`,
    "Content-Type: text/plain; charset=utf-8",
    "Content-Transfer-Encoding: base64",
    "",
    b64(letterBody(input.body, input.date)),
    `--${boundary}`,
    "Content-Type: application/pdf",
    "Content-Transfer-Encoding: base64",
    `Content-Disposition: attachment; filename*=UTF-8''${encodeURIComponent(input.name)}`,
    "",
    b64(input.pdf),
    `--${boundary}--`,
    "",
  ].join("\r\n");
}
