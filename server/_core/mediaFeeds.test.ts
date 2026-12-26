import { describe, expect, it } from "vitest";
import { parseRecentSubstackPosts } from "./substack";
import { parseYouTubeFeed } from "./youtubeFeed";

describe("editorial media artwork", () => {
  it("retains the cover and distinct body images from multiple Substack posts", () => {
    const xml = `<rss><channel>
      <item><title>Article one</title><link>https://media.rtsg.org/p/one</link>
      <media:content url="https://example.com/cover.jpg" medium="image"/>
      <content:encoded><![CDATA[
        <img src="https://example.com/cover.jpg" />
        <img src="https://example.com/body.jpg?a=1&amp;b=2" />
        <img src="https://example.com/body.jpg?a=1&amp;b=2" />
        <img src="https://example.com/tracking-pixel.gif"/>
        <img src="data:image/png;base64,example"/>
      ]]></content:encoded></item>
      <item><title>Article two</title><link>https://media.rtsg.org/p/two</link>
      <description><![CDATA[<img src="https://example.com/second.jpg"/>]]></description></item>
      </channel></rss>`;
    const posts = parseRecentSubstackPosts(xml);
    expect(posts).toHaveLength(2);
    expect(posts[0]).toMatchObject({ imageUrl: "https://example.com/cover.jpg", bodyImages: ["https://example.com/body.jpg?a=1&b=2"] });
    expect(posts[1].imageUrl).toBe("https://example.com/second.jpg");
  });

  it("skips invalid feed entries and exposes no more than eight posts", () => {
    const items = Array.from({ length: 10 }, (_, i) => `<item><title>Post ${i}</title><link>https://media.rtsg.org/p/${i}</link></item>`).join("");
    expect(parseRecentSubstackPosts(items)).toHaveLength(8);
    expect(parseRecentSubstackPosts("<item><title>Missing link</title></item>")).toEqual([]);
  });

  it("parses multiple official channel feed videos, deduplicates, and limits them", () => {
    const entry = (id: string) => `<entry><title>Research &amp; Media</title><yt:videoId>${id}</yt:videoId><published>2026-12-20T12:00:00Z</published></entry>`;
    const entries = Array.from({ length: 8 }, (_, i) => entry(`1234567890${i}`)).join("");
    const videos = parseYouTubeFeed(`<feed>${entry("invalid")}${entry("12345678900")}${entries}</feed>`);
    expect(videos).toHaveLength(6);
    expect(videos[0]).toEqual({ videoId: "12345678900", title: "Research & Media", thumbnail: "https://i.ytimg.com/vi/12345678900/hqdefault.jpg", publishedAt: "2026-12-20T12:00:00Z" });
    expect(new Set(videos.map(video => video.videoId)).size).toBe(6);
  });
});
