import { OpError } from "@/lib/ops";
import { checkOrigin, handle, readJson } from "@/lib/server/http";
import { importLaw } from "@/lib/server/lawFetch";

/** Downloads an act from the Sejm's API: { what: key or ELI id, articles?: string[] }. */
export async function POST(req: Request) {
  return handle(async () => {
    checkOrigin(req);
    const { what, articles } = await readJson<{ what?: unknown; articles?: unknown }>(req);
    if (typeof what !== "string" || (articles !== undefined && !(Array.isArray(articles) && articles.every((a) => typeof a === "string")))) throw new OpError("Podaj ustawę.");
    try {
      const { doc, missing, updated } = await importLaw(what, articles as string[] | undefined);
      return { id: doc.id, title: doc.title, sections: doc.sections.length, missing, updated };
    } catch (err) {
      throw err instanceof OpError ? err : new OpError((err as Error).message, 502);
    }
  });
}
