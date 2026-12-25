/** What Cerber does by itself while it is open, or when it is run from the Task Scheduler: it takes in and prepares, never sends. */
import { today } from "../dates";
import { dropLeaks, hasLeaks } from "../demo";
import { dropTrash, expired, lettersDue, prepareLetters, unreferenced } from "../ops";
import { mutate, readDb } from "./db";
import { deleteStored } from "./files";
import { scanInboxDir } from "./inbox";

export async function routine(): Promise<{ taken: number; failed: string[]; prepared: { caseId: number; title: string }[] }> {
  const inbox = await scanInboxDir();
  if (hasLeaks(await readDb())) await mutate(dropLeaks);
  if ((await readDb()).trash.some((x) => expired(x))) {
    const gone = await mutate((db) => unreferenced(db, dropTrash(db, (x) => expired(x))));
    for (const f of gone) await deleteStored(f);
  }
  // Writing makes every open page reload, so nothing is written when there is nothing to prepare.
  const prepared = lettersDue(await readDb(), today()).length ? await mutate((db) => prepareLetters(db, today())) : [];
  return { ...inbox, prepared: prepared.map((x) => ({ caseId: x.caseId, title: x.draft.title })) };
}
