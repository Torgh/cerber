import { NextResponse } from "next/server";
import { today } from "@/lib/dates";
import { calendar } from "@/lib/ics";
import { readDb } from "@/lib/server/db";
import { handle } from "@/lib/server/http";

export const dynamic = "force-dynamic";

/** Open deadlines as an .ics file. */
export async function GET() {
  return handle(
    async () =>
      new NextResponse(calendar(await readDb(), today(), new Date().toISOString()), {
        headers: {
          "Content-Type": "text/calendar; charset=utf-8",
          "Content-Disposition": 'attachment; filename="cerber-terminy.ics"',
          "Cache-Control": "no-store",
          "X-Content-Type-Options": "nosniff",
        },
      }),
  );
}
