import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { GLOBE_PROFILES } from "../shared/globeProfiles";
import { getGlobeArchiveLink } from "../shared/globeArchiveLinks";

describe("globe archive destinations", () => {
  const seed = readFileSync(
    new URL("../drizzle/0014_sources_archive.sql", import.meta.url),
    "utf8"
  );
  const directories = new Map(
    Array.from(
      seed.matchAll(
        /INSERT INTO `archive_directories`.*?VALUES \('([^']+)',(NULL|'[^']+'),/g
      ),
      ([, id, parent]) => [id, parent === "NULL" ? null : parent.slice(1, -1)]
    )
  );

  it("links every globe profile to a real archive category or country directory", () => {
    for (const profile of GLOBE_PROFILES) {
      const link = getGlobeArchiveLink(profile.id);
      expect(link, profile.id).not.toBeNull();
      const url = new URL(link!.href, "https://rtsg.org");
      expect(url.pathname).toBe("/archive");
      expect(directories.get(url.searchParams.get("category")!)).toBeNull();
      const directory = url.searchParams.get("directory");
      if (directory)
        expect(directories.get(directory)).toBe(
          url.searchParams.get("category")
        );
    }
  });

  it("handles differing directory names and honest regional fallbacks", () => {
    expect(getGlobeArchiveLink("soviet-union")?.directory).toBe(
      "russia-soviet"
    );
    expect(getGlobeArchiveLink("china")?.directory).toBe("china-communist");
    expect(getGlobeArchiveLink("north-korea")?.directory).toBe("korea-north");
    expect(getGlobeArchiveLink("palestine")?.directory).toBe(
      "israel-palestine"
    );
    expect(getGlobeArchiveLink("united-states")?.directory).toBe("america");
    expect(getGlobeArchiveLink("laos")?.href).toBe(
      "/archive?category=east-asia-oceania"
    );
    expect(getGlobeArchiveLink("angola")?.href).toBe(
      "/archive?category=west-asia-africa"
    );
    expect(getGlobeArchiveLink("unknown")).toBeNull();
  });
});
