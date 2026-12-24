import { describe, expect, it } from "vitest";
import { parseEml } from "./eml";
import { msgText } from "./msg";

const eml = (s: string) => new Uint8Array(Buffer.from(s.replace(/\n/g, "\r\n"), "utf8"));

describe("saved e-mails (.eml)", () => {
  it("reads headers, nested text and attachments", () => {
    const m = parseEml(
      eml(`From: =?UTF-8?B?U3DDs8WCZHppZWxuaWE=?= <biuro@example.pl>
To: "Nowak, Jan" <jan@example.pl>, ewa@example.pl
Cc: Rada <rada@example.pl>
Subject: =?iso-8859-2?Q?Odpowied=BC?= =?utf-8?Q?_nr_1?=
Date: Fri, 02 Oct 2026 10:00:00 +0200
Content-Type: multipart/mixed; boundary="out"

--out
Content-Type: multipart/alternative; boundary="out-in"

--out-in
Content-Type: text/plain; charset=utf-8
Content-Transfer-Encoding: quoted-printable

Dzie=C5=84 dobry,=
 naprawa jutro.
--out-in
Content-Type: text/html

<p>HTML</p>
--out-in--
--out
Content-Type: application/pdf; name="x.pdf"
Content-Disposition: attachment; filename*0*=UTF-8''pismo%20;
 filename*1*=%C5%BC.pdf
Content-Transfer-Encoding: base64

JVBERg==
--out
Content-Type: image/png
Content-ID: <logo>
Content-Transfer-Encoding: base64

iVBORw==
--out
Content-Type: message/rfc822

Subject: Dawny mail

x
--out--
`),
    );
    expect(m).toMatchObject({ subject: "Odpowiedź nr 1", fromName: "Spółdzielnia", fromEmail: "biuro@example.pl", date: "2026-10-02T08:00:00.000Z", body: "Dzień dobry, naprawa jutro." });
    expect(m.recipients).toEqual([
      { name: "Nowak, Jan", email: "jan@example.pl", kind: "to" },
      { name: undefined, email: "ewa@example.pl", kind: "to" },
      { name: "Rada", email: "rada@example.pl", kind: "cc" },
    ]);
    expect(m.attachments.map((a) => [a.name, a.mime, a.data?.byteLength, a.inline, a.embedded])).toEqual([
      ["pismo ż.pdf", "application/pdf", 4, undefined, undefined],
      ["załącznik", "image/png", 4, true, undefined],
      ["Dawny mail", "message/rfc822", undefined, undefined, true],
    ]);
    expect(msgText(m)).toContain("Załączniki: pismo ż.pdf");
  });

  it("falls back to the HTML part and an unknown charset, and refuses other files", () => {
    const m = parseEml(eml("Subject: x\nContent-Type: text/html; charset=nope\n\n<p>Witam</p><style>a{}</style>"));
    expect(m.body).toContain("Witam");
    expect(m.date).toBeUndefined();
    expect(parseEml(eml("Subject: x\nContent-Type: multipart/mixed\n\nbody")).body).toBeUndefined();
    expect(() => parseEml(eml("zwykły tekst"))).toThrow(".eml");
  });
});
