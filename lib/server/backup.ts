import "server-only";
/** A full backup: one .zip with the data and every scan. Restoring puts it in place of the current data, which is kept as a copy. */
import fs from "node:fs/promises";
import path from "node:path";
import { strFromU8, strToU8, unzipSync, Zip, ZipDeflate, ZipPassThrough } from "fflate";
import { allFiles, OpError, replaceData } from "../ops";
import { emptyDb, type Case, type Db, type FileRef } from "../types";
import { keepCopy, mutate, readCopy, readDb } from "./db";
import { filePath, MAX_FILE_BYTES, mimeOf } from "./files";

const DATA = "cerber.json";
/** The plain zip format ends at 4 GB. */
const MAX_ZIP = 4 * 1024 ** 3 - 64 * 1024 ** 2;

const entryName = (f: Pick<FileRef, "id" | "name">) => `files/${path.basename(filePath(f))}`;
const distinct = (files: FileRef[]) => [...new Map(files.map((f) => [f.id, f])).values()];

/** The backup as a stream: the files are read one by one, so a big archive does not sit in memory. */
export async function exportBackup(): Promise<ReadableStream<Uint8Array>> {
  const db = await readDb();
  const files = distinct(allFiles(db));
  if (files.reduce((s, f) => s + f.size, 0) > MAX_ZIP) throw new OpError("Skany zajmują ponad 4 GB, za dużo na jeden plik. Skopiuj cały folder danych.");
  let i = -1;
  let zip: Zip;
  return new ReadableStream<Uint8Array>({
    start(controller) {
      zip = new Zip((err, chunk, final) => {
        if (err) return controller.error(err);
        if (chunk.length) controller.enqueue(chunk);
        if (final) controller.close();
      });
    },
    async pull() {
      if (i < 0) {
        const entry = new ZipDeflate(DATA);
        zip.add(entry);
        entry.push(strToU8(JSON.stringify(db)), true);
        i = 0;
        return;
      }
      for (; i < files.length; i++) {
        // A scan missing on disk must not stop the backup of the rest.
        const data = await fs.readFile(filePath(files[i])).catch(() => undefined);
        if (!data) continue;
        const entry = new ZipPassThrough(entryName(files[i++]));
        zip.add(entry);
        entry.push(new Uint8Array(data), true);
        return;
      }
      zip.end();
    },
  });
}

const isObject = (x: unknown): x is Record<string, unknown> => !!x && typeof x === "object" && !Array.isArray(x);

/** The data of a backup, checked: a wrong or newer file must not replace anything. */
export function parseData(raw: string): Db {
  const bad = (why: string) => new OpError(`To nie jest kopia Cerbera: ${why}.`);
  let x: unknown;
  try {
    x = JSON.parse(raw);
  } catch {
    throw bad("pliku z danymi nie da się odczytać");
  }
  if (!isObject(x) || !Array.isArray(x.cases)) throw bad("brakuje listy spraw");
  const empty = emptyDb();
  if (typeof x.version !== "number" || x.version > empty.version) throw new OpError("Kopia pochodzi z nowszej wersji Cerbera. Zaktualizuj aplikację.");
  const db = { ...empty } as Record<string, unknown>;
  for (const k of [...Object.keys(empty), "coop"]) {
    if (x[k] === undefined) continue;
    if (Array.isArray(db[k]) && !Array.isArray(x[k])) throw bad(`uszkodzona część „${k}”`);
    db[k] = x[k];
  }
  const out = db as unknown as Db;
  const okCase = (c: Case) => isObject(c) && Number.isInteger(c.id) && typeof c.title === "string" && [c.events, c.deadlines, c.drafts].every(Array.isArray) && c.events.every((e) => isObject(e) && Array.isArray(e.files));
  if (!out.cases.every(okCase)) throw bad("uszkodzona sprawa");
  let files: FileRef[];
  try {
    files = allFiles(out);
    for (const f of files) {
      filePath(f); // throws for an id that is not ours
      f.mime = mimeOf(f.name); // how a file is shown never comes from the backup
    }
  } catch {
    throw bad("uszkodzona lista plików");
  }
  out.nextCaseId = Math.max(1, Number(out.nextCaseId) || 1, ...out.cases.map((c) => c.id + 1));
  return out;
}

export interface Restored {
  cases: number;
  /** Files the data points to that are neither in the backup nor on disk. */
  missing: number;
  /** The copy of the data from before. */
  kept?: string;
}

const onDisk = (f: FileRef) => fs.stat(filePath(f)).then((s) => s.isFile(), () => false);

async function putInPlace(next: Db): Promise<Restored> {
  const kept = await mutate(async (db) => {
    const name = await keepCopy();
    replaceData(db, next);
    return name;
  });
  const there = await Promise.all(distinct(allFiles(next)).map(onDisk));
  return { cases: next.cases.length, missing: there.filter((x) => !x).length, kept };
}

/** Restores a .zip made by exportBackup. Scans already on disk stay as they are, and none is deleted. */
export async function restoreBackup(zip: Uint8Array): Promise<Restored> {
  let entries: Record<string, Uint8Array>;
  try {
    entries = unzipSync(zip, { filter: (f) => f.name === DATA || (f.name.startsWith("files/") && f.originalSize <= MAX_FILE_BYTES) });
  } catch {
    throw new OpError("Tego pliku nie da się otworzyć jako kopii (.zip).");
  }
  if (!entries[DATA]) throw new OpError("To nie jest kopia Cerbera: brakuje w niej danych.");
  const next = parseData(strFromU8(entries[DATA]));
  const written: string[] = [];
  try {
    // Only files the data points to, under names made here: the names in the archive are never used as a path.
    for (const f of distinct(allFiles(next))) {
      const data = entries[entryName(f)];
      if (!data || (await onDisk(f))) continue;
      await fs.mkdir(path.dirname(filePath(f)), { recursive: true });
      await fs.writeFile(filePath(f), data, { flag: "wx" });
      written.push(filePath(f));
    }
    return await putInPlace(next);
  } catch (err) {
    for (const p of written) await fs.rm(p, { force: true });
    throw err;
  }
}

/** Restores one of the daily copies. They hold the data only, so a scan deleted since then stays missing. */
export async function restoreCopy(name: string): Promise<Restored> {
  const raw = await readCopy(name);
  if (raw === undefined) throw new OpError("Nie ma takiej kopii.", 404);
  return putInPlace(parseData(raw));
}
