/** A letter as a printable page. The Word version is in lib/server/docx.ts. */
import { letterBody } from "./letters";
import { escapeHtml } from "./report";

export interface LetterLine {
  text: string;
  kind: "date" | "heading" | "line";
}

/** The lines of a letter: "City, 2 October 2026" stands on the right, a line in capitals is the heading. */
export function letterLines(body: string, date: string): LetterLine[] {
  return letterBody(body, date)
    .replace(/\r\n?/g, "\n")
    .trim()
    .split("\n")
    .map((text) => {
      if (/^[^,\d]{2,40}, (?:dnia )?\d{1,2} \p{L}+ \d{4} r\.$/u.test(text.trim())) return { text: text.trim(), kind: "date" };
      if (/\p{Lu}{4}/u.test(text) && !/\p{Ll}/u.test(text)) return { text: text.trim(), kind: "heading" };
      return { text, kind: "line" };
    });
}

export function letterHtml(title: string, body: string, date: string): string {
  const lines = letterLines(body, date)
    .map((l) => (l.kind === "line" ? `<p>${escapeHtml(l.text) || "&nbsp;"}</p>` : l.kind === "date" ? `<p class="date">${escapeHtml(l.text)}</p>` : `<h1>${escapeHtml(l.text)}</h1>`))
    .join("\n");
  return `<!doctype html>
<html lang="pl">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escapeHtml(title)}</title>
<style>
  @page { size: A4; margin: 22mm 20mm; }
  body { font: 12pt/1.45 "Times New Roman", Georgia, serif; color: #000; background: #fff; max-width: 170mm; margin: 24px auto; padding: 0 16px; }
  p { margin: 0; overflow-wrap: anywhere; }
  .date { text-align: right; }
  h1 { font-size: 13pt; text-align: center; margin: 6pt 0; }
  .no-print { font: 14px/1.5 system-ui, sans-serif; color: #444; margin: 0 0 24px; }
  @media print { .no-print { display: none; } body { margin: 0; padding: 0; max-width: none; } }
</style>
</head>
<body>
<p class="no-print">Ctrl+P: wydrukuj albo zapisz jako PDF. Tej linii nie będzie na wydruku.</p>
${lines}
</body>
</html>
`;
}
