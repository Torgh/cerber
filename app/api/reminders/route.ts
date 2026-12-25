import { checkOrigin, handle } from "@/lib/server/http";
import { reminderState, setReminder } from "@/lib/server/schedule";

export const dynamic = "force-dynamic";

/** Is the daily reminder on, and at what time. */
export async function GET() {
  return handle(() => reminderState());
}

/** Turns it on, off or to another hour: { time: "09:00" } or { time: null }. */
export async function POST(req: Request) {
  return handle(async () => {
    checkOrigin(req);
    const { time } = (await req.json()) as { time: unknown };
    return await setReminder(time === null ? null : String(time));
  });
}
