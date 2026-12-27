import { today } from "@/lib/dates";
import * as ops from "@/lib/ops";
import { mutate } from "@/lib/server/db";
import { deleteStored } from "@/lib/server/files";
import { badArgs, checkOrigin, handle, readJson } from "@/lib/server/http";
import type { Case, Db, FileRef } from "@/lib/types";

/* eslint-disable @typescript-eslint/no-explicit-any */

/**
 * Changes without files, as { op, args }. The ops are the same ones the MCP server uses. A switch,
 * not a lookup by name, so a request can never reach anything but these operations.
 */
function run(db: Db, op: unknown, a: any): unknown {
  switch (op) {
    case "createCase":
      return ops.createCase(db, a);
    case "updateCase":
      return ops.updateCase(db, a.caseId, a.patch);
    case "deleteCase":
      return ops.deleteCase(db, a.caseId);
    case "linkCases":
      return ops.linkCases(db, a.caseId, a.otherCaseId, a.unlink);
    case "updateEvent":
      return ops.updateEvent(db, a.caseId, a.eventId, a.patch);
    case "deleteEvent":
      return ops.deleteEvent(db, a.caseId, a.eventId);
    case "shareEvent":
      return ops.shareEvent(db, a.caseId, a.eventId, a.otherCaseId, a.replyDeadline);
    case "linkEvents":
      return ops.linkEvents(db, a.caseId, a.eventId, a.otherCaseId, a.otherEventId);
    case "removeFile":
      return ops.removeFile(db, a.caseId, a.eventId, a.fileId);
    case "noteCall":
      return ops.noteCall(db, a.caseId, a.call);
    case "addObservation":
      return ops.addObservation(db, a.caseId, a.observation);
    case "deleteObservation":
      return ops.deleteObservation(db, a.caseId, a.id);
    case "deleteCost":
      return ops.deleteCost(db, a.caseId, a.id);
    case "addSuitDeadline":
      return ops.addSuitDeadline(db, a.caseId, a.suit);
    case "addDeadline":
      return ops.addDeadline(db, a.caseId, a.deadline, today());
    case "updateDeadline":
      return ops.updateDeadline(db, a.caseId, a.deadlineId, a.patch);
    case "deleteDeadline":
      return ops.deleteDeadline(db, a.caseId, a.deadlineId);
    case "addDraft": {
      const { files: _files, ...meta } = a.meta ?? {}; // files come only through /api/upload
      return ops.addDraft(db, a.caseId, a.title, a.body, meta);
    }
    case "saveAnalysis":
      return ops.saveAnalysis(db, a.caseId, a.eventId, { ...a.analysis, by: "user" });
    case "completeCase":
      return ops.completeCase(db, a.caseId, a.input, today());
    case "updateDraft": {
      const { files: _files, ...patch } = a.patch ?? {};
      return ops.updateDraft(db, a.caseId, a.draftId, patch);
    }
    case "removeDraftFile":
      return ops.removeDraftFile(db, a.caseId, a.draftId, a.fileId);
    case "deleteDraft":
      return ops.deleteDraft(db, a.caseId, a.draftId);
    case "deleteInbox":
      return ops.deleteInbox(db, a.id);
    case "restoreTrash":
      return ops.restoreTrash(db, a.id);
    case "emptyTrash":
      return ops.dropTrash(db, () => true);
    case "deleteRules":
      return ops.deleteRules(db, a.id);
    case "setDeadlineRule":
      return ops.setDeadlineRule(db, a.category, a.days, a.source);
    case "setOrganRule":
      return ops.setOrganRule(db, a.organ, a.patch);
    case "setFilingRule":
      return ops.setFilingRule(db, a);
    case "saveCoop":
      return ops.saveCoop(db, a);
    case "savePerson":
      return ops.savePerson(db, a);
    case "deletePerson":
      return ops.deletePerson(db, a.id);
    default:
      throw new ops.OpError(`Nieznana operacja ${typeof op === "string" ? op : typeof op}.`);
  }
}

/** Files the operation took out of the data (the trash or a linked letter may still use them). */
function released(op: string, result: any): FileRef[] {
  switch (op) {
    case "deleteEvent":
    case "linkEvents":
    case "deleteDraft":
    case "deleteInbox":
    case "emptyTrash":
      return result as FileRef[];
    case "removeFile":
    case "removeDraftFile":
      return [result as FileRef];
    case "deleteCase": {
      const c = result as Case;
      return [...c.events.flatMap((e) => e.files), ...c.drafts.flatMap((d) => d.files ?? [])];
    }
    case "deleteRules":
      return result?.file ? [result.file as FileRef] : [];
    default:
      return [];
  }
}

export async function POST(req: Request) {
  return handle(async () => {
    checkOrigin(req);
    const { op, args } = await readJson<{ op: unknown; args: any }>(req);
    // An unknown operation throws inside mutate, before anything is written.
    const { result, gone } = await mutate((db: Db) => {
      const result = run(db, op, args ?? {});
      return { result, gone: ops.unreferenced(db, released(String(op), result)) };
    }).catch((err) => {
      throw badArgs(op, err);
    });
    for (const f of gone) await deleteStored(f);
    return { ok: true, result };
  });
}
