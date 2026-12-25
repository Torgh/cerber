/** Papers that go with a letter and are signed by hand: a power of attorney and a sheet for the neighbours' signatures. */
import { formatLong } from "./dates";
import { memberNeeded } from "./filing";
import { escapeHtml } from "./report";
import { OUTGOING_KINDS, type Case, type Db, type Draft, type Person } from "./types";

const LINE = "........................................................";

/**
 * A power of attorney for letters to the cooperative. It leaves out the general meeting, which has rules of its own
 * (art. 8³ of the act on housing cooperatives). What is not known stays a dotted line to fill in by hand.
 */
export function attorneyBody(db: Pick<Db, "coop">, p: { member?: Person; proxy?: Person; subject?: string }): string {
  const coop = db.coop?.name ?? LINE;
  return [
    `${db.coop?.city ?? "[miejscowość]"}, {data}`,
    "",
    "PEŁNOMOCNICTWO",
    "",
    "Mocodawca (członek spółdzielni):",
    p.member?.name ?? LINE,
    p.member?.address ?? LINE,
    "",
    "Pełnomocnik:",
    p.proxy?.name ?? LINE,
    p.proxy?.address ?? LINE,
    "",
    `Udzielam pełnomocnictwa do reprezentowania mnie przed: ${coop}${db.coop?.address ? `, ${db.coop.address}` : ""}, ${p.subject ? `w sprawie: ${p.subject}` : "w sprawach dotyczących mojego lokalu i nieruchomości, w której się znajduje"}.`,
    "",
    "Pełnomocnictwo obejmuje:",
    "1. składanie i podpisywanie w moim imieniu pism, wniosków, skarg i odwołań oraz odbieranie odpowiedzi;",
    "2. wgląd do dokumentów i odbieranie ich kopii w zakresie, w jakim przysługuje to mnie jako członkowi;",
    "3. udział w oględzinach i rozmowach oraz podpisywanie protokołów z oględzin.",
    "",
    "Pełnomocnictwo nie obejmuje udziału w Walnym Zgromadzeniu ani zaciągania zobowiązań. Obowiązuje do pisemnego odwołania.",
    "",
    "",
    LINE,
    "(własnoręczny podpis mocodawcy)",
  ].join("\n");
}

export interface SignerHint {
  /** Where the rule comes from. */
  why: string;
  /** Who signed the last letter although a member should have. */
  sender: Person;
  member?: Person;
}

/** The last letter was signed by somebody else than a member, in a case where a member has to sign. */
export function signerHint(db: Pick<Db, "filingRules" | "people">, c: Case): SignerHint | undefined {
  if (c.stage === "closed") return undefined;
  const why = memberNeeded(db, c);
  const last = c.events.findLast((e) => OUTGOING_KINDS.includes(e.kind) && !e.authority && e.senderId)?.senderId;
  const sender = db.people.find((p) => p.id === last);
  if (!why || !sender || sender.role === "member") return undefined;
  const member = db.people.find((p) => p.id === sender.proxyFor && p.role === "member") ?? db.people.find((p) => p.role === "member");
  return { why, sender, member };
}

/** Rows left for people who are not on the list yet. */
const SPARE = 8;

/** The sheet neighbours sign. It names the letter, so that the signatures cannot be put under another one. */
export function signaturesHtml(db: Pick<Db, "coop">, d: Draft, date: string): string {
  const rows = [...(d.group ?? []), ...Array.from({ length: SPARE }, () => "")]
    .map((x, i) => {
      const at = x.indexOf(",");
      const [name, address] = at < 0 ? [x, ""] : [x.slice(0, at), x.slice(at + 1)];
      return `<tr><td>${i + 1}</td><td>${escapeHtml(name.trim())}</td><td>${escapeHtml(address.trim())}</td><td></td></tr>`;
    })
    .join("\n");
  const title = `Lista podpisów: ${d.title}`;
  return `<!doctype html>
<html lang="pl">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escapeHtml(title)}</title>
<style>
  @page { size: A4; margin: 20mm; }
  body { font: 12pt/1.4 "Times New Roman", Georgia, serif; color: #000; background: #fff; max-width: 170mm; margin: 24px auto; padding: 0 16px; }
  h1 { font-size: 14pt; text-align: center; }
  table { width: 100%; border-collapse: collapse; margin: 12pt 0; }
  th, td { border: 1px solid #000; padding: 4pt 6pt; text-align: left; overflow-wrap: anywhere; }
  td { height: 24pt; }
  tr { break-inside: avoid; }
  thead { display: table-header-group; }
  small { font-size: 9.5pt; }
  .no-print { font: 14px/1.5 system-ui, sans-serif; color: #444; }
  @media print { .no-print { display: none; } body { margin: 0; padding: 0; max-width: none; } }
</style>
</head>
<body>
<p class="no-print">Wydrukuj (Ctrl+P), zbierz podpisy i dodaj skan listy do projektu pisma. Tej linii nie będzie na wydruku.</p>
<h1>LISTA PODPISÓW</h1>
<p>Popieram pismo „${escapeHtml(d.title)}” z ${escapeHtml(formatLong(date))}, kierowane do: ${escapeHtml(d.authority ?? db.coop?.name ?? LINE)}. Znam jego treść.</p>
<table>
<thead><tr><th>Lp.</th><th>Imię i nazwisko</th><th>Adres lokalu</th><th>Podpis</th></tr></thead>
<tbody>
${rows}
</tbody>
</table>
<p><small>Dane z listy służą tylko do poparcia tego pisma i trafią do jego adresata.</small></p>
</body>
</html>
`;
}
