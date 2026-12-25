/** What Cerber does by itself while it is open, or when it is run from the Task Scheduler: it takes in and prepares, never sends. */
import { today } from "../dates";
import { dropLeaks, hasLeaks } from "../demo";
import { lettersDue, prepareLetters } from "../ops";
import { mutate, readDb } from "./db";
import { scanInboxDir } from "./inbox";

export async function routine(): Promise<{ taken: number; failed: string[]; prepared: { caseId: number; title: string }[] }> {
  const inbox = await scanInboxDir();
  if (hasLeaks(await readDb())) await mutate(dropLeaks);
  // Writing makes every open page reload, so nothing is written when there is nothing to prepare.
  const prepared = lettersDue(await readDb(), today()).length ? await mutate((db) => prepareLetters(db, today())) : [];
  return { ...inbox, prepared: prepared.map((x) => ({ caseId: x.caseId, title: x.draft.title })) };
}
