import { OpError } from "@/lib/ops";
import { checkOrigin, handle } from "@/lib/server/http";
import { scanInboxDir, takeDropped } from "@/lib/server/inbox";

/**
 * The inbox. Multipart: files dropped in the app, with an optional sentence ("note"). Anything else: a look into the
 * watched folder, which the open page asks for from time to time.
 */
export async function POST(req: Request) {
  return handle(async () => {
    checkOrigin(req);
    if (!req.headers.get("content-type")?.startsWith("multipart/form-data")) return await scanInboxDir();
    const form = await req.formData();
    const files = [];
    for (const f of form.getAll("files")) if (f instanceof File && f.size) files.push({ name: f.name, data: new Uint8Array(await f.arrayBuffer()) });
    const note = String(form.get("note") ?? "").trim();
    if (!files.length && !note) throw new OpError("Nie wybrano plików.");
    return { items: await takeDropped(files, note) };
  });
}
