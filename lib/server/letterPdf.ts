/**
 * Everything to send in one PDF: the letter, its attachments and, for a complaint, the earlier correspondence with a
 * chronology. Drawn with the canvas library Cerber already uses for scans; pages of attached PDFs go in as pictures.
 */
import type { SKRSContext2D } from "@napi-rs/canvas";
import sharp from "sharp";
import { chronology } from "../report";
import { letterLines } from "../letterView";
import { packagePlan } from "../package";
import type { Case, Db, Draft, FileRef } from "../types";
import { parseEml } from "./eml";
import { readStored } from "./files";
import { msgText, parseMsg } from "./msg";
import { pdfPageCount, pdfPageImages } from "./pdf";

const W = 595;
const H = 842;
const MARGIN = 57;
const FONT = '"Times New Roman", "Liberation Serif", "DejaVu Serif", serif';
/** Pages taken from one attached PDF. */
const MAX_PAGES = 60;

interface Line {
  text: string;
  size?: number;
  bold?: boolean;
  align?: "right" | "center";
}

/** Splits a line into rows no wider than the page; a word longer than a row is cut. */
function wrap(ctx: Pick<CanvasRenderingContext2D, "measureText">, text: string, width: number): string[] {
  const rows: string[] = [];
  let row = "";
  for (let word of text.split(" ")) {
    if (row && ctx.measureText(`${row} ${word}`).width > width) {
      rows.push(row);
      row = "";
    }
    while (!row && ctx.measureText(word).width > width) {
      let n = word.length - 1;
      while (n > 1 && ctx.measureText(word.slice(0, n)).width > width) n--;
      rows.push(word.slice(0, n));
      word = word.slice(n);
    }
    row = row ? `${row} ${word}` : word;
  }
  return [...rows, row];
}

export async function packagePdf(db: Db, c: Case, d: Draft, date: string): Promise<Uint8Array> {
  return (await packageFiles(db, c, d, date)).pdf;
}

/** The PDF, the files that could not become its pages, to attach beside it, and the names of those that are gone from the disk. */
export async function packageFiles(db: Db, c: Case, d: Draft, date: string): Promise<{ pdf: Uint8Array; apart: { name: string; mime: string; data: Uint8Array }[]; missing: string[] }> {
  const { PDFDocument, loadImage } = await import("@napi-rs/canvas");
  const doc = new PDFDocument({ title: d.title });

  const write = (lines: Line[]) => {
    let ctx = doc.beginPage(W, H);
    let y = MARGIN;
    for (const l of lines) {
      const size = l.size ?? 12;
      const font = `${l.bold ? "bold " : ""}${size}px ${FONT}`;
      ctx.font = font;
      for (const row of wrap(ctx, l.text, W - 2 * MARGIN)) {
        if (y + size > H - MARGIN) {
          doc.endPage();
          ctx = doc.beginPage(W, H);
          ctx.font = font;
          y = MARGIN;
        }
        ctx.fillStyle = "#000";
        const free = W - 2 * MARGIN - ctx.measureText(row).width;
        ctx.fillText(row, MARGIN + (l.align === "right" ? free : l.align === "center" ? free / 2 : 0), y + size);
        y += size * 1.35;
      }
    }
    doc.endPage();
  };
  const picture = async (jpeg: Uint8Array) => {
    const img = await loadImage(Buffer.from(jpeg));
    const k = Math.min((W - 40) / img.width, (H - 40) / img.height);
    // The library types its PDF page as a browser canvas; it takes its own images.
    const ctx = doc.beginPage(W, H) as unknown as SKRSContext2D;
    ctx.drawImage(img, (W - img.width * k) / 2, (H - img.height * k) / 2, img.width * k, img.height * k);
    doc.endPage();
  };
  const failed: FileRef[] = [];
  const attach = async (f: FileRef) => {
    const data = await readStored(f);
    if (f.mime === "application/pdf") {
      const total = await pdfPageCount(data);
      if (total > MAX_PAGES) throw new Error("za długi");
      // Read every page first: a damaged file must not leave half of itself behind.
      const pages = await pdfPageImages(data, Array.from({ length: total }, (_, i) => i + 1));
      for (const p of pages) await picture(Buffer.from(p.data, "base64"));
    } else if (f.mime.startsWith("image/")) {
      await picture(await sharp(data).rotate().resize({ width: 1800, height: 1800, fit: "inside", withoutEnlargement: true }).flatten({ background: "#fff" }).jpeg({ quality: 85 }).toBuffer());
    } else {
      const text = f.mime === "message/rfc822" ? msgText(parseEml(data)) : f.mime === "application/vnd.ms-outlook" ? msgText(parseMsg(data)) : new TextDecoder().decode(data);
      write([{ text: f.name, bold: true }, { text: "" }, ...text.split(/\r?\n/).map((t) => ({ text: t, size: 11 }))]);
    }
  };

  write(letterLines(d.body, date).map((l) => ({ text: l.text, bold: l.kind === "heading", align: l.kind === "date" ? "right" : l.kind === "heading" ? "center" : undefined })));
  const plan = packagePlan(db, c, d);
  for (const f of plan.files) {
    try {
      await attach(f);
    } catch {
      failed.push(f);
    }
  }
  for (const x of plan.chronologies) write(chronology(x, db, date).map((l) => ({ text: l.text, bold: l.heading, size: l.heading ? 13 : 11 })));
  const apart = [...plan.apart, ...failed];
  if (apart.length) write([{ text: "Załączniki przekazane osobno", bold: true }, { text: "" }, ...apart.map((f) => ({ text: `- ${f.name}` }))]);
  const read = await Promise.all(apart.map(async (f) => ({ name: f.name, mime: f.mime, data: await readStored(f).catch(() => undefined) })));
  return { pdf: new Uint8Array(doc.close()), apart: read.flatMap((f) => (f.data ? [{ ...f, data: f.data }] : [])), missing: read.flatMap((f) => (f.data ? [] : [f.name])) };
}
