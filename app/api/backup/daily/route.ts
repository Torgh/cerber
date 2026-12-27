import { restoreCopy } from "@/lib/server/backup";
import { listCopies } from "@/lib/server/db";
import { checkOrigin, handle, readJson } from "@/lib/server/http";

export const dynamic = "force-dynamic";

/** The copies Cerber makes by itself. */
export async function GET() {
  return handle(async () => ({ copies: await listCopies() }));
}

/** Goes back to one of them: { name }. */
export async function POST(req: Request) {
  return handle(async () => {
    checkOrigin(req);
    const { name } = await readJson<{ name: unknown }>(req);
    return await restoreCopy(String(name));
  });
}
