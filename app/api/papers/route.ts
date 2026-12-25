import { NextResponse } from "next/server";
import { today } from "@/lib/dates";
import { letterHtml } from "@/lib/letterView";
import { getCase, OpError } from "@/lib/ops";
import { attorneyBody } from "@/lib/papers";
import { scopedDb } from "@/lib/scope";
import { readDb } from "@/lib/server/db";
import { letterDocx } from "@/lib/server/docx";
import { handle } from "@/lib/server/http";

export const dynamic = "force-dynamic";

/** A power of attorney to print and sign: ?member=, ?proxy= (ids of people), ?case= (for one case only), ?format=docx. */
export async function GET(req: Request) {
  return handle(async () => {
    const q = new URL(req.url).searchParams;
    const db = await readDb();
    const person = (key: string) => {
      const id = q.get(key);
      const p = id ? db.people.find((x) => x.id === id) : undefined;
      if (id && !p) throw new OpError("Nie ma takiej osoby.", 404);
      return p;
    };
    const caseId = q.get("case");
    if (caseId && !/^\d+$/.test(caseId)) throw new OpError("Nieprawidłowy numer sprawy.");
    const c = caseId ? getCase(db, Number(caseId)) : undefined;
    const body = attorneyBody(scopedDb(db, c), { member: person("member"), proxy: person("proxy"), subject: c?.title });
    if (q.get("format") === "docx")
      return new NextResponse(Buffer.from(await letterDocx("Pełnomocnictwo", body, today())), {
        headers: {
          "Content-Type": "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
          "Content-Disposition": `attachment; filename*=UTF-8''${encodeURIComponent("Pełnomocnictwo.docx")}`,
          "Cache-Control": "no-store",
          "X-Content-Type-Options": "nosniff",
        },
      });
    return new NextResponse(letterHtml("Pełnomocnictwo", body, today()), {
      headers: {
        "Content-Type": "text/html; charset=utf-8",
        "Content-Security-Policy": "default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'",
        "X-Content-Type-Options": "nosniff",
        "Cache-Control": "no-store",
      },
    });
  });
}
