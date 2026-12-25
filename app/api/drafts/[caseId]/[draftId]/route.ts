import { NextResponse } from "next/server";
import { today } from "@/lib/dates";
import { letterHtml } from "@/lib/letterView";
import { getCase, getDraft, OpError } from "@/lib/ops";
import { ccEmails, emailOf, letterEml } from "@/lib/package";
import { signaturesHtml } from "@/lib/papers";
import { emptyFields } from "@/lib/presend";
import { readDb } from "@/lib/server/db";
import { letterDocx } from "@/lib/server/docx";
import { handle } from "@/lib/server/http";
import { packageFiles } from "@/lib/server/letterPdf";

export const dynamic = "force-dynamic";

const download = (data: Uint8Array | string, type: string, name: string) =>
  new NextResponse(Buffer.from(data as string), {
    headers: { "Content-Type": type, "Content-Disposition": `attachment; filename*=UTF-8''${encodeURIComponent(name)}`, "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" },
  });

/**
 * A letter to print, or with ?format: docx = a Word document, pdf = the letter with its attachments in one file,
 * eml = an unsent e-mail with that file, signatures = the sheet for the neighbours' signatures. PDF and e-mail are ready to send, so a letter with blanks is refused; a
 * printed page or a Word file can still be filled in by hand.
 */
export async function GET(req: Request, ctx: { params: Promise<{ caseId: string; draftId: string }> }) {
  return handle(async () => {
    const { caseId, draftId } = await ctx.params;
    if (!/^\d+$/.test(caseId)) throw new OpError("Nieprawidłowy numer sprawy.", 400);
    const db = await readDb();
    const c = getCase(db, Number(caseId));
    const d = getDraft(c, draftId);
    const date = d.sentAt ?? today();
    const format = new URL(req.url).searchParams.get("format");
    const name = d.title.replace(/[^\p{L}\p{N} #-]+/gu, " ").replace(/\s+/g, " ").trim().slice(0, 80) || "pismo";
    if (format === "docx") return download(await letterDocx(d.title, d.body, date), "application/vnd.openxmlformats-officedocument.wordprocessingml.document", `${name}.docx`);
    if (format === "pdf" || format === "eml") {
      const empty = d.sentAt ? [] : emptyFields(d.body);
      if (empty.length) throw new OpError(`Pismo ma puste miejsca: ${empty.join(", ")}. Uzupełnij je przed pobraniem.`, 409);
      const { pdf, apart } = await packageFiles(db, c, d, date);
      if (format === "pdf") return download(pdf, "application/pdf", `${name}.pdf`);
      return download(letterEml({ to: emailOf(db, d), cc: ccEmails(db, d), subject: d.title, body: d.body, date, pdf, name: `${name}.pdf`, attachments: apart }), "message/rfc822", `${name}.eml`);
    }
    if (format === "signatures" && !d.group) throw new OpError("To pismo nie jest zbiorowe.", 404);
    return new NextResponse(format === "signatures" ? signaturesHtml(db, d, date) : letterHtml(d.title, d.body, date), {
      headers: {
        "Content-Type": "text/html; charset=utf-8",
        "Content-Security-Policy": "default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'",
        "X-Content-Type-Options": "nosniff",
        "Cache-Control": "no-store",
      },
    });
  });
}
