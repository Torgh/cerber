/**
 * Sending a letter from the user's own mailbox (SMTP). The account comes only from .env.local: it is never stored with
 * the cases, shown in the app or available to the MCP server. Called after the user confirms the recipients in the app.
 */
import "server-only";
import nodemailer from "nodemailer";
import { OpError } from "../ops";
import { validEmail } from "../package";

export interface MailAccount {
  host: string;
  port: number;
  user: string;
  password: string;
  from: string;
}

/** The account to send from, or undefined when it is not set up. */
export function mailAccount(env: Record<string, string | undefined> = process.env): MailAccount | undefined {
  const get = (k: string) => env[`CERBER_SMTP_${k}`]?.trim();
  const [host, user, password] = [get("HOST"), get("USER"), get("PASSWORD")];
  if (!host || !user || !password) return undefined;
  const from = env.CERBER_MAIL_FROM?.trim() || user;
  const port = Number(get("PORT") || 465);
  if (!validEmail(from) || !Number.isInteger(port) || port < 1 || port > 65535) return undefined;
  return { host, port, user, password, from };
}

export interface Sent {
  accepted: string[];
  rejected: string[];
  /** What the server said when it took the message. */
  response: string;
}

/** Errors after which the message certainly did not go out. */
const NOT_SENT = new Set(["EAUTH", "EDNS", "ETLS", "EENVELOPE", "ENOAUTH"]);

/** Always encrypted: TLS from the start on port 465, required STARTTLS on any other. */
export async function sendMail(account: MailAccount, to: string[], raw: string): Promise<Sent> {
  const transport = nodemailer.createTransport({
    host: account.host,
    port: account.port,
    secure: account.port === 465,
    requireTLS: account.port !== 465,
    auth: { user: account.user, pass: account.password },
    connectionTimeout: 15_000,
    greetingTimeout: 15_000,
    socketTimeout: 60_000,
    disableFileAccess: true,
    disableUrlAccess: true,
  });
  try {
    const info = await transport.sendMail({ envelope: { from: account.from, to }, raw });
    return { accepted: info.accepted.map(String), rejected: (info.rejected ?? []).map(String), response: info.response };
  } catch (err) {
    const e = err as { code?: string; originalCode?: string; responseCode?: number };
    if (e.code === "EAUTH") throw new OpError("Serwer poczty odrzucił logowanie. Sprawdź CERBER_SMTP_USER i CERBER_SMTP_PASSWORD (Gmail wymaga hasła aplikacji). Nic nie wysłano.", 502);
    if (e.responseCode || NOT_SENT.has(e.code ?? "") || e.originalCode === "ECONNREFUSED") throw new OpError(`Nie wysłano: ${e.responseCode ? `serwer poczty odmówił (${e.responseCode})` : "brak połączenia z serwerem poczty"}.`, 502);
    // The connection broke: the server may have taken the message just before.
    throw new OpError("Połączenie z serwerem poczty zostało przerwane i nie wiadomo, czy pismo wyszło. Sprawdź folder Wysłane, zanim wyślesz je ponownie; jeśli tam jest, użyj przycisku „Oznacz jako wysłane”.", 502);
  } finally {
    transport.close();
  }
}
