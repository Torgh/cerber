import { checkOrigin, handle } from "@/lib/server/http";
import { routine } from "@/lib/server/routine";

/** The open page asks for this from time to time: look into the watched folder, prepare letters for missed deadlines. */
export async function POST(req: Request) {
  return handle(async () => {
    checkOrigin(req);
    return await routine();
  });
}
