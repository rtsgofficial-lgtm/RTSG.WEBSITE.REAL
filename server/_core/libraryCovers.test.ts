import { describe, expect, it } from "vitest";
import { libraryBooks, libraryCoverUrl } from "../../shared/libraryBooks";
import { matchLibraryCover } from "./libraryCovers";

describe("RTSG reading collection", () => {
  it("includes all 146 books in the supplied order", () => {
    expect(libraryBooks).toHaveLength(146);
    expect(libraryBooks.map(b => b.id)).toEqual(Array.from({ length: 146 }, (_, i) => i + 1));
    expect(libraryBooks[0].title).toContain("The Devil’s Chessboard");
    expect(libraryBooks[145].title).toBe("Shocks and Rivalries in the Middle East and North Africa");
    expect(libraryBooks.every(b => b.title && b.author)).toBe(true);
  });

  it("uses HTTPS external cover references only", () => {
    const urls = libraryBooks.map(b => libraryCoverUrl(b.id)).filter((url): url is string => !!url);
    expect(urls.length).toBeGreaterThan(100);
    expect(urls.every(url => new URL(url).protocol === "https:" && new URL(url).hostname !== "rtsg.org")).toBe(true);
    expect(libraryCoverUrl(147)).toBeNull();
  });

  it("prefers the correct title and author over a similarly named book", () => {
    const book = libraryBooks[121]; // Dune by Frank Herbert
    expect(matchLibraryCover(book, [
      { title: "Dune Messiah", author_name: ["Frank Herbert"], cover_i: 111 },
      { title: "Dune", author_name: ["Another Author"], cover_i: 222 },
      { title: "Dune", author_name: ["Frank Herbert"], cover_i: 333 },
    ])).toBe(333);
  });

  it("rejects mismatched authors and invalid cover identifiers", () => {
    expect(matchLibraryCover(libraryBooks[0], [
      { title: "The Devil's Chessboard", author_name: ["Wrong Author"], cover_i: 10 },
      { title: "The Devil's Chessboard", author_name: ["David Talbot"], cover_i: -1 },
    ])).toBeNull();
  });

  it("matches diacritics and punctuation consistently", () => {
    expect(matchLibraryCover(libraryBooks[16], [
      { title: "Procès du communisme à Toulouse", author_name: ["Etienne Cabet"], cover_i: 15 },
    ])).toBe(15);
  });
});
