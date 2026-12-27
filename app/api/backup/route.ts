import { NextResponse } from "next/server";
import { today } from "@/lib/dates";
import { OpError } from "@/lib/ops";
import { exportBackup, restoreBackup } from "@/lib/server/backup";
import { checkOrigin, handle, readForm } from "@/lib/server/http";

export const dynamic = "force-dynamic";

/** Everything in one .zip: the data and the scans. */
export async function GET() {
  return handle(
    async () =>
      new NextResponse(await exportBackup(), {
        headers: {
          "Content-Type": "application/zip",
          "Content-Disposition": `attachment; filename="cerber-kopia-${today()}.zip"`,
          "Cache-Control": "no-store",
          "X-Content-Type-Options": "nosniff",
        },
      }),
  );
}

/** Puts a backup in place of the current data: the .zip under "file". */
export async function POST(req: Request) {
  return handle(async () => {
    checkOrigin(req);
    const file = (await readForm(req)).get("file");
    if (!(file instanceof File) || !file.size) throw new OpError("Wybierz plik kopii (.zip).");
    return await restoreBackup(new Uint8Array(await file.arrayBuffer()));
  });
}
