import type { Express } from "express";
import { libraryBooks, type LibraryBook } from "../../shared/libraryBooks";

type CatalogEntry = { title?: string; author_name?: string[]; cover_i?: number };
const successfulTtl = 7 * 24 * 60 * 60 * 1000;
const emptyTtl = 60 * 60 * 1000;
const cache = new Map<number, { value: string | null; expires: number }>();
const pending = new Map<number, Promise<string | null>>();
let nextRequestAt = 0;

// Keep requests within the public catalog API's default rate limit.
// Only small metadata responses are fetched by this server; visitors request
// the cover bytes directly from the catalog's image host.
async function catalogSlot() {
  const scheduled = Math.max(Date.now(), nextRequestAt);
  nextRequestAt = scheduled + 1100;
  await new Promise<void>(resolve => setTimeout(resolve, Math.max(0, scheduled - Date.now())));
}

function normalize(value: string) {
  return value.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase()
    .replace(/[’']/g, "").replace(/[^a-z0-9]+/g, " ").trim();
}

const lookupTitles: Record<number, string> = {
  13: "Collected works",
  49: "Left-wing communism an infantile disorder",
  88: "Capital",
};

function primaryAuthor(author: string) {
  const lead = author.split(/ and | et al\.| \(ed|,/)[0].trim();
  if (["Author unspecified", "Soviet collection", "Official Soviet party publication"].includes(lead)) return "";
  return normalize(lead).split(" ").at(-1) ?? "";
}

export function matchLibraryCover(book: LibraryBook, entries: CatalogEntry[]): number | null {
  const surname = primaryAuthor(book.author);
  const title = normalize(lookupTitles[book.id] || (surname ? book.title.split(":")[0].replace(/, Vols?\..*$/i, "") : book.title));
  const words = title.split(" ");
  let best: { id: number; score: number } | undefined;
  for (const entry of entries) {
    if (!entry.title || !Number.isSafeInteger(entry.cover_i) || entry.cover_i! <= 0) continue;
    const actual = normalize(entry.title);
    const authorMatches = !surname || entry.author_name?.some(name => normalize(name).split(" ").includes(surname));
    if (!authorMatches) continue;
    const exact = actual === title;
    const prefixed = actual.startsWith(title + " ");
    // Avoid matching unrelated books with short titles, and require the
    // supplied author's surname whenever one is available.
    if (!exact && !(surname && prefixed && words.length >= 3)) continue;
    const score = (exact ? 10 : 6) + (surname ? 3 : 0);
    if (!best || score > best.score) best = { id: entry.cover_i!, score };
  }
  return best?.id ?? null;
}

async function findCover(book: LibraryBook) {
  await catalogSlot();
  const author = primaryAuthor(book.author);
  const title = lookupTitles[book.id] || (author ? book.title.split(":")[0].replace(/, Vols?\..*$/i, "") : book.title);
  const params = new URLSearchParams({
    title,
    fields: "title,author_name,cover_i",
    limit: "10",
  });
  if (author) params.set("author", author);
  const response = await fetch(`https://openlibrary.org/search.json?${params}`, {
    headers: { "User-Agent": "RTSG Reading Collection (https://rtsg.org/library)", Accept: "application/json" },
    signal: AbortSignal.timeout(6000),
  });
  if (!response.ok) throw new Error("Catalog request failed");
  const data = await response.json() as { docs?: CatalogEntry[] };
  const coverId = matchLibraryCover(book, data.docs ?? []);
  return coverId ? `https://covers.openlibrary.org/b/id/${coverId}-L.jpg?default=false` : null;
}

function resolveCover(book: LibraryBook): Promise<string | null> {
  const cached = cache.get(book.id);
  if (cached && cached.expires > Date.now()) return Promise.resolve(cached.value);
  const ongoing = pending.get(book.id);
  if (ongoing) return ongoing;
  const task = findCover(book).then(value => {
    cache.set(book.id, { value, expires: Date.now() + (value ? successfulTtl : emptyTtl) });
    return value;
  }).finally(() => pending.delete(book.id));
  pending.set(book.id, task);
  return task;
}

export function registerLibraryCovers(app: Express) {
  app.get("/api/library/covers/:id", async (req, res) => {
    const id = Number(req.params.id);
    const book = Number.isSafeInteger(id) ? libraryBooks[id - 1] : undefined;
    if (!book) {
      res.status(404).json({ error: "Book not found" });
      return;
    }
    try {
      const coverUrl = await resolveCover(book);
      res.set("Cache-Control", coverUrl ? "public, max-age=86400" : "public, max-age=3600");
      res.json({ coverUrl });
    } catch {
      res.set("Cache-Control", "no-store");
      res.status(503).json({ coverUrl: null });
    }
  });
}
