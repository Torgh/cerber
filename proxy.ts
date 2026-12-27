import { NextResponse, type NextRequest } from "next/server";
import { localRequest } from "@/lib/localRequest";

/** Cerber holds private letters and scans: every page and API route answers only this computer (see localRequest). */
export function proxy(request: NextRequest) {
  if (localRequest(request.method, request.headers)) return NextResponse.next();
  return NextResponse.json({ error: "Cerber odpowiada tylko na tym komputerze i tylko własnej stronie." }, { status: 403 });
}

export const config = {
  // Everything but the built files and the icons, which hold nothing private.
  matcher: ["/((?!_next/static|_next/image|icon.svg|icon-small.svg).*)"],
};
