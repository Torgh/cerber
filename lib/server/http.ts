import "server-only";
import { NextResponse } from "next/server";
import { OpError } from "../errors";

/**
 * The app listens on 127.0.0.1 only, but a web page open in the same browser could still post to it.
 * Changes are accepted only from the app's own origin.
 */
export function checkOrigin(req: Request) {
  const origin = req.headers.get("origin");
  if (!origin) return;
  const host = URL.canParse(origin) ? new URL(origin).hostname : ""; // a sandboxed page sends "null"
  if (host !== "127.0.0.1" && host !== "localhost") throw new OpError("Niedozwolone źródło żądania.", 403);
}

/** The JSON object in the request. */
export async function readJson<T>(req: Request): Promise<T> {
  const body: unknown = await req.json().catch(() => undefined);
  if (typeof body !== "object" || body === null) throw new OpError("Nieprawidłowe żądanie: oczekiwano danych JSON.");
  return body as T;
}

export async function readForm(req: Request): Promise<FormData> {
  return req.formData().catch(() => {
    throw new OpError("Nieprawidłowe żądanie: oczekiwano formularza z plikami.");
  });
}

/** Arguments of the wrong shape surface as a TypeError inside an operation. That is a bad request, not a fault of the server. */
export function badArgs(op: unknown, err: unknown): unknown {
  if (!(err instanceof TypeError)) return err;
  console.error(err);
  return new OpError(`Nieprawidłowe dane operacji ${String(op)}.`);
}

/** Runs a request. An OpError is told to the user as it is; anything else is logged and answered in general words. */
export async function handle(fn: () => Promise<unknown>): Promise<NextResponse> {
  try {
    const out = await fn();
    return out instanceof NextResponse ? out : NextResponse.json(out ?? { ok: true });
  } catch (err) {
    if (err instanceof OpError) return NextResponse.json({ error: err.message }, { status: err.status });
    console.error(err);
    return NextResponse.json({ error: "Nieoczekiwany błąd Cerbera. Szczegóły są w oknie, w którym działa serwer." }, { status: 500 });
  }
}
