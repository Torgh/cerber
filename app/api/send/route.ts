import { createHash } from "node:crypto";
import { today } from "@/lib/dates";
import { getCase, getDraft, OpError, sendDraft } from "@/lib/ops";
import { ccEmails, draftVersion, emailOf, letterEml, validEmail } from "@/lib/package";
import { emptyFields } from "@/lib/presend";
import { mutate, readDb } from "@/lib/server/db";
import { deleteStored, storeFile } from "@/lib/server/files";
import { checkOrigin, handle, readJson } from "@/lib/server/http";
import { packageFiles } from "@/lib/server/letterPdf";
import { mailAccount, sendMail } from "@/lib/server/mail";
import type { FileRef } from "@/lib/types";

/** Letters going out right now: a second click must not send the same one twice. */
const busy = new Set<string>();

/**
 * Sends a letter by e-mail after the user confirmed it in the app: { caseId, draftId, version, to, cc }. The recipients
 * and the version are those the user saw; when anything changed since, nothing is sent. Then the letter goes on the
 * timeline with a copy of the message as proof.
 */
export async function POST(req: Request) {
  return handle(async () => {
    if (!req.headers.get("origin")) throw new OpError("Wysłać można tylko z aplikacji.", 403);
    checkOrigin(req);
    const { caseId, draftId, version, to, cc } = await readJson<{ caseId: number; draftId: string; version: string; to: string; cc: string[] }>(req);
    const account = mailAccount();
    if (!account) throw new OpError("Nie ustawiono konta poczty (CERBER_SMTP_… w .env.local).");
    const key = `${caseId}/${draftId}`;
    if (busy.has(key)) throw new OpError("To pismo jest właśnie wysyłane.", 409);
    busy.add(key);
    try {
      const db = await readDb();
      const c = getCase(db, caseId);
      const d = getDraft(c, draftId);
      if (d.sentAt) throw new OpError(`To pismo jest już oznaczone jako wysłane ${d.sentAt}.`, 409);
      if (version !== draftVersion(d)) throw new OpError("Pismo zmieniło się od otwarcia okna. Przeczytaj je jeszcze raz i wyślij ponownie.", 409);
      const empty = emptyFields(d.body);
      if (empty.length) throw new OpError(`Pismo ma puste miejsca: ${empty.join(", ")}. Uzupełnij je przed wysłaniem.`, 409);
      const known = emailOf(db, d);
      const copies = ccEmails(db, d);
      if (typeof to !== "string" || !validEmail(to) || (known && known !== to) || JSON.stringify(cc ?? []) !== JSON.stringify(copies) || !copies.every(validEmail))
        throw new OpError("Adres odbiorcy jest nieprawidłowy albo zmienił się od otwarcia okna. Nic nie wysłano.", 409);

      const date = today();
      const { pdf, apart, missing } = await packageFiles(db, c, d, date);
      if (missing.length) throw new OpError(`Nie ma na dysku plików: ${missing.join(", ")}. Dodaj je ponownie albo usuń z projektu. Nic nie wysłano.`, 409);
      const name = `${d.title.replace(/[^\p{L}\p{N} #-]+/gu, " ").replace(/\s+/g, " ").trim().slice(0, 80) || "pismo"}.pdf`;
      const id = createHash("sha256").update(`${key}/${version}/${date}`).digest("hex").slice(0, 32);
      const raw = letterEml({ to, cc: copies, subject: d.title, body: d.body, date, pdf, name, attachments: apart, sent: { from: account.from, at: new Date(), id: `${id}@${account.from.split("@")[1]}` } });
      const sent = await sendMail(account, [to, ...copies], raw);

      const stored: FileRef[] = [];
      try {
        stored.push(await storeFile(`wyslany e-mail ${date}.eml`, new TextEncoder().encode(raw)));
        const note = [`Wysłane z Cerbera na ${[to, ...copies].join(", ")}.`, `Serwer poczty: ${sent.response.slice(0, 200)}`, sent.rejected.length ? `Odrzucone adresy: ${sent.rejected.join(", ")}.` : ""].filter(Boolean).join("\n");
        const { event, deadline } = await mutate((x) => sendDraft(x, caseId, draftId, { date, method: "email", description: note, files: stored }));
        return { eventId: event.id, due: deadline?.due, rejected: sent.rejected };
      } catch (err) {
        for (const f of stored) await deleteStored(f);
        console.error(err);
        throw new OpError("E-mail został wysłany, ale nie udało się tego zapisać. Nie wysyłaj ponownie: użyj przycisku Wysłane.", 500);
      }
    } finally {
      busy.delete(key);
    }
  });
}
