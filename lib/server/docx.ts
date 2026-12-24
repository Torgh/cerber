/** A letter as a Word document. */
import { AlignmentType, Document, Packer, Paragraph, TextRun } from "docx";
import { letterLines } from "../letterView";

const FONT = "Times New Roman";

export async function letterDocx(title: string, body: string, date: string): Promise<Uint8Array> {
  const children = letterLines(body, date).map(
    (l) =>
      new Paragraph({
        alignment: l.kind === "date" ? AlignmentType.RIGHT : l.kind === "heading" ? AlignmentType.CENTER : undefined,
        children: [new TextRun({ text: l.text, bold: l.kind === "heading", font: FONT })],
      }),
  );
  const doc = new Document({
    title,
    creator: "Cerber",
    styles: { default: { document: { run: { font: FONT, size: 24 }, paragraph: { spacing: { line: 300 } } } } },
    sections: [{ properties: { page: { size: { width: 11906, height: 16838 }, margin: { top: 1250, bottom: 1250, left: 1130, right: 1130 } } }, children }],
  });
  return new Uint8Array(await Packer.toBuffer(doc));
}
