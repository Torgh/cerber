"use client";
import type { Db, InboxItem } from "@/lib/types";

/** `fetch` that says in Polish that Cerber does not answer (the browser's own message is English and technical). */
async function request(url: string, init?: RequestInit): Promise<Response> {
  try {
    return await fetch(url, init);
  } catch {
    throw new Error("Brak połączenia z Cerberem. Sprawdź, czy jest uruchomiony, i spróbuj ponownie.");
  }
}

async function parse(res: Response) {
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(body.error ?? `Błąd ${res.status}`);
  return body;
}

export async function action<T = unknown>(op: string, args: unknown): Promise<T> {
  const res = await request("/api/action", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ op, args }) });
  return (await parse(res)).result as T;
}

export async function upload<T = unknown>(op: string, args: unknown, files: File[]): Promise<T> {
  const form = new FormData();
  form.set("op", op);
  form.set("args", JSON.stringify(args));
  for (const f of files) form.append("files", f);
  return parse(await request("/api/upload", { method: "POST", body: form }));
}

export async function loadState(since?: string): Promise<{ db: Db; today: string; dataDir: string; mailFrom: string | null } | null> {
  const res = await request(`/api/state${since ? `?since=${encodeURIComponent(since)}` : ""}`, { cache: "no-store" });
  if (res.status === 204) return null;
  return parse(res);
}

/** Puts dropped files (or just a sentence) into the inbox. */
export async function toInbox(files: File[], note = ""): Promise<InboxItem[]> {
  const form = new FormData();
  form.set("note", note);
  for (const f of files) form.append("files", f);
  return (await parse(await request("/api/inbox", { method: "POST", body: form }))).items;
}

/** Looks into the watched folder and prepares letters for missed deadlines. */
export async function routine(): Promise<{ failed: string[] }> {
  return parse(await request("/api/routine", { method: "POST" }));
}

export interface ReminderState {
  supported: boolean;
  enabled: boolean;
  time?: string;
}

/** The daily Windows notification: is it on, and at what time. */
export async function loadReminder(): Promise<ReminderState> {
  return parse(await request("/api/reminders", { cache: "no-store" }));
}

export async function saveReminder(time: string | null): Promise<ReminderState> {
  return parse(await request("/api/reminders", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ time }) }));
}

export interface Restored {
  cases: number;
  missing: number;
}

export async function restoreBackup(file: File): Promise<Restored> {
  const form = new FormData();
  form.set("file", file);
  return parse(await request("/api/backup", { method: "POST", body: form }));
}

/** The copies Cerber makes by itself, newest first. */
export async function loadCopies(): Promise<{ name: string; at: string }[]> {
  return (await parse(await request("/api/backup/daily", { cache: "no-store" }))).copies;
}

export async function restoreCopy(name: string): Promise<Restored> {
  return parse(await request("/api/backup/daily", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ name }) }));
}

/** Sends a letter by e-mail, exactly the version and the recipients the user has just confirmed. */
export async function sendLetter(input: { caseId: number; draftId: string; version: string; to: string; cc: string[] }): Promise<{ due?: string; rejected: string[] }> {
  return parse(await request("/api/send", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(input) }));
}

export const fileUrl = (id: string) => `/api/files/${id}`;

export async function demo(load: boolean): Promise<{ first?: number }> {
  return parse(await request("/api/demo", { method: load ? "POST" : "DELETE" }));
}

/** Fetches an act from the Sejm's API and saves it. */
export async function downloadLaw(what: string, articles?: string[]): Promise<{ title: string; missing: string[]; updated: boolean }> {
  return parse(await request("/api/laws", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ what, articles }) }));
}
