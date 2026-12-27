/** Taking things into the inbox: files dropped in the app, and those left in a watched folder (CERBER_INBOX_DIR). */
import fs from "node:fs/promises";
import path from "node:path";
import { letterDateIn, referenceIn } from "../inbox";
import { addInbox, type InboxInput } from "../ops";
import type { FileRef, InboxItem } from "../types";
import { mutate } from "./db";
import { parseEml } from "./eml";
import { deleteStored, MAX_FILE_BYTES, mimeOf, storeFile } from "./files";
import { parseMsg } from "./msg";
import { pdfText } from "./pdf";

interface Incoming {
  name: string;
  data: Uint8Array;
}

const MAX_TEXT = 8000;
const isMail = (name: string) => /\.(eml|msg)$/i.test(name);
const isNote = (name: string) => /\.(txt|md)$/i.test(name);
const readPdf = async (data: Uint8Array) => (await pdfText(data).catch(() => [])).join("\n");

/** The day in Poland, whatever the time zone of the message. */
const warsawDay = (iso?: string) => (iso ? new Date(iso).toLocaleDateString("sv-SE", { timeZone: "Europe/Warsaw" }) : undefined);

async function describe(files: Incoming[]): Promise<Omit<InboxInput, "files" | "via">> {
  const mail = files.find((f) => isMail(f.name));
  if (mail) {
    const m = /\.msg$/i.test(mail.name) ? parseMsg(mail.data) : parseEml(mail.data);
    // The letter itself is usually attached: its number and date count more than those of the message.
    let letter = "";
    for (const a of m.attachments.filter((x) => x.data && /\.pdf$/i.test(x.name)).slice(0, 3)) letter += `${await readPdf(a.data!)}\n`;
    const text = [m.body, letter].filter((x) => x?.trim()).join("\n\n");
    return {
      kind: "mail",
      subject: m.subject,
      from: m.fromName ?? m.fromEmail,
      fromEmail: m.fromEmail,
      toEmails: m.recipients.flatMap((r) => r.email ?? []),
      date: warsawDay(m.date),
      letterDate: letterDateIn(letter),
      reference: referenceIn(letter) ?? referenceIn(`${m.subject ?? ""}\n${m.body ?? ""}`),
      text: text.slice(0, MAX_TEXT),
    };
  }
  const note = files.filter((f) => isNote(f.name)).map((f) => new TextDecoder().decode(f.data).trim()).filter(Boolean).join("\n");
  let text = "";
  for (const f of files.filter((x) => /\.pdf$/i.test(x.name)).slice(0, 3)) text += `${await readPdf(f.data)}\n`;
  const scan = files.some((f) => /\.pdf$/i.test(f.name));
  return { kind: scan ? "scan" : "photo", note: note || undefined, letterDate: letterDateIn(text), reference: referenceIn(text), text: text.trim().slice(0, MAX_TEXT) || undefined };
}

/** Stores one thing: an e-mail, a scan, or photos with a sentence about them. */
async function take(files: Incoming[], via: InboxItem["via"], note?: string): Promise<InboxItem> {
  const about = await describe(files);
  const stored: FileRef[] = [];
  try {
    // A note becomes the text of the item; on its own it is still kept as a file.
    const keep = files.filter((f) => !isNote(f.name));
    for (const f of keep) stored.push(await storeFile(f.name, f.data));
    return await mutate((db) => addInbox(db, { ...about, note: [about.note, note?.trim()].filter(Boolean).join("\n") || undefined, files: stored, via }));
  } catch (err) {
    for (const f of stored) await deleteStored(f);
    throw err;
  }
}

/** Files dropped together: every e-mail on its own, the rest as one thing (the pages of a scan, photos of one problem). */
export async function takeDropped(files: Incoming[], note?: string): Promise<InboxItem[]> {
  const out: InboxItem[] = [];
  const rest = files.filter((x) => !isMail(x.name));
  // The sentence belongs to the photos or scans; with e-mails alone it is about them.
  for (const f of files.filter((x) => isMail(x.name))) out.push(await take([f], "drop", rest.length ? undefined : note));
  if (rest.length || (note?.trim() && !out.length)) out.push(await take(rest, "drop", note));
  return out;
}

export const inboxDir = () => process.env.CERBER_INBOX_DIR?.trim() || undefined;

/** Files taken from the folder are moved here, never deleted. */
export const TAKEN = "przyjete";
/** A file still being copied or synchronised changes: it is left for the next look. */
const SETTLED_MS = 5_000;
/** Names cameras and messengers give: they say nothing about the picture. */
const CAMERA = /^(?:img|dsc|dscn|pxl|image|photo|zdjecie|scan|skan|screenshot|signal|whatsapp|received)?[\s_-]*(?:image)?[\s_-]*\d[\d\s_().:-]*(?:~\d+|[a-z]{0,4}\d*)?$/i;

let scanning: Promise<{ taken: number; failed: string[] }> | undefined;

/** Takes what is new in the watched folder. Only files lying directly in it; one look at a time. */
export function scanInboxDir(now = Date.now()): Promise<{ taken: number; failed: string[] }> {
  return (scanning ??= scan(now).finally(() => (scanning = undefined)));
}

/** The folder is the user's own, known only when the app runs: the build must not look for it among its files. */
async function scan(now: number): Promise<{ taken: number; failed: string[] }> {
  const dir = inboxDir();
  if (!dir) return { taken: 0, failed: [] };
  const entries = await fs.readdir(/*turbopackIgnore: true*/ dir, { withFileTypes: true }).catch(() => []);
  const groups = new Map<string, { name: string; settled: boolean }[]>();
  for (const e of entries) {
    if (!e.isFile() || e.name.startsWith(".") || mimeOf(e.name) === "application/octet-stream") continue;
    const stat = await fs.lstat(path.join(/*turbopackIgnore: true*/ dir, e.name)).catch(() => undefined);
    if (!stat?.isFile() || !stat.size || stat.size > MAX_FILE_BYTES) continue;
    // "kaluza.jpg" with "kaluza.txt" is one report; an e-mail is always its own.
    const key = isMail(e.name) ? e.name : path.parse(e.name).name.toLowerCase();
    groups.set(key, [...(groups.get(key) ?? []), { name: e.name, settled: now - Math.max(stat.mtimeMs, stat.ctimeMs) >= SETTLED_MS }]);
  }
  let taken = 0;
  const failed: string[] = [];
  for (const group of groups.values()) {
    if (group.some((f) => !f.settled)) continue;
    // Moving comes first: when the app and the MCP server look at once, only one of them gets the file.
    const moved: { from: string; to: string; name: string }[] = [];
    try {
      await fs.mkdir(path.join(dir, TAKEN), { recursive: true });
      for (const f of group) {
        const from = path.join(/*turbopackIgnore: true*/ dir, f.name);
        const to = path.join(dir, TAKEN, await freeName(path.join(dir, TAKEN), f.name));
        await fs.rename(from, to);
        moved.push({ from, to, name: f.name });
      }
      const files = await Promise.all(moved.map(async (m) => ({ name: m.name, data: new Uint8Array(await fs.readFile(m.to)) })));
      const said = path.parse(group[0].name).name;
      const named = !files.some((f) => isMail(f.name) || isNote(f.name) || /\.pdf$/i.test(f.name)) && !CAMERA.test(said);
      await take(files, "folder", named ? said.replace(/[_]+/g, " ") : undefined);
      taken++;
    } catch (err) {
      for (const m of moved) await fs.rename(m.to, m.from).catch(() => {});
      if ((err as NodeJS.ErrnoException).code !== "ENOENT") failed.push(group[0].name);
    }
  }
  return { taken, failed };
}

async function freeName(dir: string, name: string): Promise<string> {
  const { name: base, ext } = path.parse(name);
  for (let i = 1; ; i++) {
    const candidate = i === 1 ? name : `${base} (${i})${ext}`;
    if (!(await fs.stat(path.join(dir, candidate)).catch(() => undefined))) return candidate;
  }
}
