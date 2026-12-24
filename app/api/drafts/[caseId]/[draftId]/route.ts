import { NextResponse } from "next/server";
import { today } from "@/lib/dates";
import { letterHtml } from "@/lib/letterView";
import { getCase, getDraft, OpError } from "@/lib/ops";
import { readDb } from "@/lib/server/db";
import { letterDocx } from "@/lib/server/docx";
import { handle } from "@/lib/server/http";

export const dynamic = "force-dynamic";

/** A letter to print (or save as PDF), or with ?format=docx as a Word document. */
export async function GET(req: Request, ctx: { params: Promise<{ caseId: string; draftId: string }> }) {
  return handle(async () => {
    const { caseId, draftId } = await ctx.params;
    if (!/^\d+$/.test(caseId)) throw new OpError("Nieprawidłowy numer sprawy.", 400);
    const d = getDraft(getCase(await readDb(), Number(caseId)), draftId);
    const date = d.sentAt ?? today();
    if (new URL(req.url).searchParams.get("format") === "docx") {
      const name = `${d.title.replace(/[^\p{L}\p{N} #-]+/gu, " ").replace(/\s+/g, " ").trim().slice(0, 80) || "pismo"}.docx`;
      return new NextResponse(Buffer.from(await letterDocx(d.title, d.body, date)), {
        headers: {
          "Content-Type": "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
          "Content-Disposition": `attachment; filename*=UTF-8''${encodeURIComponent(name)}`,
          "Cache-Control": "no-store",
          "X-Content-Type-Options": "nosniff",
        },
      });
    }
    return new NextResponse(letterHtml(d.title, d.body, date), {
      headers: {
        "Content-Type": "text/html; charset=utf-8",
        "Content-Security-Policy": "default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'",
        "X-Content-Type-Options": "nosniff",
        "Cache-Control": "no-store",
      },
    });
  });
}
