import * as ops from "@/lib/ops";
import { mutate } from "@/lib/server/db";
import { deleteStored, readStored, storeFile } from "@/lib/server/files";
import { badArgs, checkOrigin, handle, readForm } from "@/lib/server/http";
import { pdfText } from "@/lib/server/pdf";
import type { FileRef } from "@/lib/types";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function parseArgs(raw: string): any {
  try {
    return JSON.parse(raw) ?? {};
  } catch {
    throw new ops.OpError("Nieprawidłowe żądanie: pole args nie jest poprawnym JSON-em.");
  }
}

/**
 * Changes with files, as multipart form data: "op" (addEvent | sendDraft | attachFiles |
 * startCase | attachDraftFiles | addCost | addRules), "args" (JSON)
 * and the files under "files".
 */
export async function POST(req: Request) {
  return handle(async () => {
    checkOrigin(req);
    const form = await readForm(req);
    const op = String(form.get("op"));
    const args = parseArgs(String(form.get("args") ?? "{}"));
    const stored: FileRef[] = [];
    try {
      for (const f of form.getAll("files")) {
        if (f instanceof File && f.size) stored.push(await storeFile(f.name, new Uint8Array(await f.arrayBuffer())));
      }
      if (op === "addEvent") {
        const event = { ...args.event, files: stored };
        return await mutate((db) => (args.inboxId ? ops.fileInbox(db, args.inboxId, args.caseId, event) : ops.addEvent(db, args.caseId, event)));
      }
      if (op === "sendDraft") {
        return await mutate((db) => ops.sendDraft(db, args.caseId, args.draftId, { ...args.event, files: stored }));
      }
      if (op === "attachFiles") {
        if (!stored.length) throw new ops.OpError("Nie wybrano plików.");
        return await mutate((db) => ops.attachFiles(db, args.caseId, args.eventId, stored));
      }
      if (op === "startCase") {
        const { inboxId, ...input } = args;
        const all = { ...input, draft: { ...input.draft, files: stored } };
        return await mutate((db) => (inboxId ? ops.startFromInbox(db, inboxId, all) : ops.startCase(db, all)));
      }
      if (op === "attachDraftFiles") {
        if (!stored.length) throw new ops.OpError("Nie wybrano plików.");
        return await mutate((db) => ops.updateDraft(db, args.caseId, args.draftId, { files: stored }));
      }
      if (op === "addCost") {
        if (stored.length > 1) throw new ops.OpError("Do jednej kwoty dodaj jeden plik.");
        return await mutate((db) => ops.addCost(db, args.caseId, { ...args.cost, file: stored[0] }));
      }
      if (op === "addRules") {
        const file = stored[0];
        let text: string = args.text ?? "";
        if (!text && file) {
          const data = await readStored(file);
          if (file.mime === "application/pdf") text = (await pdfText(data)).join("\n\n");
          else if (file.mime.startsWith("text/")) text = new TextDecoder().decode(data);
        }
        if (text.replace(/\s/g, "").length < 200)
          throw new ops.OpError(
            "Ten plik nie ma warstwy tekstowej (to skan). Wklej tekst albo poproś Claude'a: „wczytaj regulamin z <ścieżka>” – przeczyta skan przez MCP.",
          );
        return await mutate((db) => ops.addRules(db, { ...args, text, file }));
      }
      throw new ops.OpError(`Nieznana operacja ${op}.`);
    } catch (err) {
      for (const f of stored) await deleteStored(f);
      throw badArgs(op, err);
    }
  });
}
