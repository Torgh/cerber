import { OpError } from "@/lib/ops";
import { checkOrigin, handle, readForm } from "@/lib/server/http";
import { takeDropped } from "@/lib/server/inbox";

/** Files dropped in the app, with an optional sentence ("note"): multipart form data. */
export async function POST(req: Request) {
  return handle(async () => {
    checkOrigin(req);
    const form = await readForm(req);
    const files = [];
    for (const f of form.getAll("files")) if (f instanceof File && f.size) files.push({ name: f.name, data: new Uint8Array(await f.arrayBuffer()) });
    const note = String(form.get("note") ?? "").trim();
    if (!files.length && !note) throw new OpError("Nie wybrano plików.");
    return { items: await takeDropped(files, note) };
  });
}
