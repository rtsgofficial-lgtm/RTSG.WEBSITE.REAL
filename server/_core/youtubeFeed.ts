/** Public channel feed used only when the existing Data API is unavailable. */
export type FeedVideo = {
  videoId: string;
  title: string | null;
  thumbnail: string;
  publishedAt?: string;
};

function readTag(entry: string, name: string): string | undefined {
  return entry.match(new RegExp(`<${name}(?:\\s[^>]*)?>([\\s\\S]*?)<\\/${name}>`, "i"))?.[1]
    ?.trim()
    .replace(/&amp;/g, "&")
    .replace(/&quot;/g, '"')
    .replace(/&apos;|&#39;/g, "'")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">");
}

export function parseYouTubeFeed(xml: string): FeedVideo[] {
  const seen = new Set<string>();
  return Array.from(xml.matchAll(/<entry(?:\s[^>]*)?>[\s\S]*?<\/entry>/gi))
    .flatMap(([entry]): FeedVideo[] => {
      const videoId = readTag(entry, "yt:videoId");
      if (!videoId || !/^[\w-]{11}$/.test(videoId) || seen.has(videoId)) return [];
      seen.add(videoId);
      const title = readTag(entry, "title") ?? null;
      return [{ videoId, title, thumbnail: `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`, publishedAt: readTag(entry, "published") }];
    })
    .slice(0, 6);
}
