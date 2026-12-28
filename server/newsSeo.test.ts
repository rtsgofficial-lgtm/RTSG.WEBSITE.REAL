import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Express, Request } from "express";
import superjson from "superjson";
import {
  buildNewsSitemap,
  registerSeoRoutes,
  renderSeoPage,
} from "./_core/seo";
import { sanitizeNewsHtml } from "./_core/newsHtml";

const db = vi.hoisted(() => ({
  getArticleById: vi.fn(),
  getArticles: vi.fn(),
  getNewsArticleById: vi.fn(),
  getNewsArticles: vi.fn(),
  getFeaturedNewsArticle: vi.fn(),
  getBreakingNewsArticle: vi.fn(),
  getNewsSitemapEntries: vi.fn(),
  isUnderConstruction: vi.fn(),
  getPageBySlug: vi.fn(),
  getPdfResources: vi.fn(),
}));
vi.mock("./db", () => db);

const now = new Date("2026-12-26T12:00:00.000Z");
const day = 24 * 3600_000;
const article = {
  id: 42,
  title: "Trade & Industry",
  subtitle: "An independent report",
  excerpt: null,
  content: "<p>Full <strong>article text</strong>.</p>",
  coverImageUrl: "https://rs.rtsg.org/cover.jpg",
  attributions: "Source",
  category: "Economy",
  tags: ["trade"],
  authorName: "RTSG News",
  authorXUrl: null,
  createdAt: new Date(now.getTime() - 10 * day),
  publishedAt: new Date(now.getTime() - day),
  editedAt: new Date(now.getTime() - 1000),
  updatedAt: now,
  status: "published" as const,
  isPublished: true,
  viewCount: 127,
  commentCount: 4,
};
const template =
  '<html><head><title>Default</title><link rel="canonical" href="https://rtsg.org/"></head><body><div id="root"></div></body></html>';
function req(host = "news.rtsg.org") {
  return {
    hostname: host,
    protocol: "https",
    headers: {},
    get: (name: string) => (name === "host" ? host : undefined),
  } as unknown as Request;
}
function jsonLd(html: string) {
  const match = html.match(
    /<script type="application\/ld\+json" id="rtsg-seo-jsonld">([^]*?)<\/script>/
  );
  return match ? JSON.parse(match[1]) : undefined;
}

function bootstrapData(html: string) {
  const match = html.match(
    /<script type="application\/json" id="rtsg-news-bootstrap">([^]*?)<\/script>/
  );
  return match ? superjson.parse<any>(match[1]) : undefined;
}

beforeEach(() => {
  vi.resetAllMocks();
  db.getNewsArticleById.mockResolvedValue(article);
  db.getNewsArticles.mockResolvedValue([article]);
  db.getFeaturedNewsArticle.mockResolvedValue(article);
  db.getBreakingNewsArticle.mockResolvedValue(undefined);
  db.getNewsSitemapEntries.mockResolvedValue([article]);
  db.getArticles.mockResolvedValue([]);
  db.isUnderConstruction.mockResolvedValue(false);
  db.getPageBySlug.mockResolvedValue(undefined);
  db.getPdfResources.mockResolvedValue([]);
});

describe("RTSG News SEO", () => {
  it("renders full article HTML and matching canonical metadata without JavaScript", async () => {
    const page = await renderSeoPage(template, "/articles/42/old-title", req());
    expect(page.status).toBe(200);
    expect(page.html).toContain(
      '<link rel="canonical" href="https://news.rtsg.org/articles/42/trade-industry"'
    );
    expect(page.html).toContain("<p>Full <strong>article text</strong>.</p>");
    expect(page.html).toContain('<time dateTime="2026-12-25T12:00:00.000Z"');
    expect(bootstrapData(page.html)).toMatchObject({
      kind: "article",
      id: 42,
      article: { content: article.content, publishedAt: article.publishedAt },
    });
    expect(bootstrapData(page.html).article).not.toHaveProperty("viewCount");
    expect(bootstrapData(page.html).article.commentCount).toBe(4);
    expect(jsonLd(page.html)).toMatchObject({
      "@type": "NewsArticle",
      headline: "Trade & Industry",
      url: "https://news.rtsg.org/articles/42/trade-industry",
      datePublished: article.publishedAt.toISOString(),
      dateModified: article.editedAt.toISOString(),
      author: { "@type": "Organization", name: "RTSG News" },
      publisher: { name: "RTSG News", "@type": "NewsMediaOrganization", parentOrganization: { "@id": "https://rtsg.org/#organization" } },
      image: ["https://rs.rtsg.org/cover.jpg"],
    });
  });

  it("includes comment totals in initial listing HTML but keeps views private", async () => {
    const page = await renderSeoPage(template, "/", req());
    expect(page.html).toContain("4 comments");
    const bootstrap = bootstrapData(page.html);
    expect(bootstrap.articles[0].commentCount).toBe(4);
    expect(bootstrap.articles[0]).not.toHaveProperty("viewCount");
    expect(bootstrap.featured).not.toHaveProperty("viewCount");
  });

  it("includes a separately pinned breaking story even outside the latest listing", async () => {
    db.getBreakingNewsArticle.mockResolvedValue({ ...article, id: 99, title: "Breaking report", viewCount: 85 });
    const page = await renderSeoPage(template, "/", req());
    const bootstrap = bootstrapData(page.html);
    expect(bootstrap.breaking.id).toBe(99);
    expect(bootstrap.featured.id).toBe(42);
    expect(bootstrap.breaking).not.toHaveProperty("viewCount");
    expect(page.html).toContain('href="/articles/99/breaking-report"');
    expect(page.html).toContain('href="/articles/42/trade-industry"');
    expect(page.html).toContain(">Breaking</p>");
    expect(page.html).toContain(">Featured</p>");
  });

  it("consolidates main-domain article aliases to the news subdomain", async () => {
    const page = await renderSeoPage(
      template,
      "/news/articles/42",
      req("rtsg.org")
    );
    expect(jsonLd(page.html).url).toBe(
      "https://news.rtsg.org/articles/42/trade-industry"
    );
    expect(page.html).toContain('href="/news"');
  });

  it("returns a 404 and noindex for absent or unpublished articles", async () => {
    db.getNewsArticleById.mockResolvedValue(undefined);
    const page = await renderSeoPage(template, "/articles/999", req());
    expect(page.status).toBe(404);
    expect(page.html).toContain('content="noindex, nofollow"');
    expect(jsonLd(page.html)).toBeUndefined();
    expect(bootstrapData(page.html)).toBeUndefined();
    expect(db.getNewsArticleById).toHaveBeenCalledWith(999);
  });

  it("renders crawlable home/category links and noindexes draft preview/search", async () => {
    const home = await renderSeoPage(template, "/", req());
    expect(home.html).toContain('href="/articles/42/trade-industry"');
    expect(home.html).toContain('href="/economy"');
    expect(bootstrapData(home.html).articles[0]).not.toHaveProperty("content");
    expect(bootstrapData(home.html).featured.id).toBe(42);
    expect(jsonLd(home.html)).toMatchObject({
      "@type": "WebSite",
      name: "RTSG News",
    });
    const category = await renderSeoPage(template, "/economy", req());
    expect(category.html).toContain("Economy | RTSG News");
    expect(db.getNewsArticles).toHaveBeenLastCalledWith({
      limit: 30,
      category: "Economy",
    });
    const preview = await renderSeoPage(template, "/preview?id=1", req());
    const search = await renderSeoPage(
      template,
      "/news/search?q=trade",
      req("rtsg.org")
    );
    expect(preview.html).toContain('content="noindex, follow"');
    expect(search.html).toContain('content="noindex, follow"');
  });

  it("only includes published news from the last 48 hours with original publication dates", () => {
    const xml = buildNewsSitemap(
      [
        article,
        { ...article, id: 43, publishedAt: new Date(now.getTime() - 3 * day) },
        { ...article, id: 44, status: "draft", isPublished: false },
        { ...article, id: 45, publishedAt: new Date(now.getTime() + day) },
      ],
      now
    );
    expect(xml).toContain("xmlns:news=");
    expect(xml).toContain("Trade &amp; Industry");
    expect(xml).toContain(
      "<news:publication_date>2026-12-25T12:00:00.000Z</news:publication_date>"
    );
    expect(xml).toContain("/articles/42/");
    expect(xml).not.toMatch(/\/articles\/(43|44|45)\//);
    expect(buildNewsSitemap([], now)).toContain("</urlset>");
  });

  it("discovers the dedicated news sitemap from the news subdomain's robots.txt", async () => {
    const routes = new Map<string, Function>();
    registerSeoRoutes({
      get: (path: string, handler: Function) => routes.set(path, handler),
    } as unknown as Express);
    const res = {
      type: vi.fn().mockReturnThis(),
      send: vi.fn().mockReturnThis(),
      set: vi.fn().mockReturnThis(),
    };
    const next = vi.fn();
    await routes.get("/robots.txt")!(req(), res, next);
    expect(res.send).toHaveBeenLastCalledWith(
      expect.stringContaining("Sitemap: https://news.rtsg.org/news-sitemap.xml")
    );
    expect(res.send.mock.lastCall![0]).toContain("Allow: /api/trpc/");
    expect(res.send.mock.lastCall![0]).toContain("Disallow: /archive");
    await routes.get("/sitemap.xml")!(req(), res, next);
    expect(res.send).toHaveBeenLastCalledWith(
      expect.stringContaining(
        "https://news.rtsg.org/articles/42/trade-industry"
      )
    );
    await routes.get("/sitemap.xml")!(req("rtsg.org"), res, next);
    expect(res.send.mock.lastCall![0]).not.toContain("/news/articles/42");
    expect(next).not.toHaveBeenCalled();
  });

  it("blocks active markup and script-closing title strings while preserving article prose", async () => {
    const content =
      '<p>Thank you <em>readers</em> <a href="https://example.com">source</a></p><script>alert(1)</script><img src=x onerror=alert(1)><a href="jav&#x61;script:alert(1)">bad</a><svg><script>alert(1)</script></svg>';
    const safe = sanitizeNewsHtml(content);
    expect(safe).toContain("<em>readers</em>");
    expect(safe).toContain('href="https://example.com"');
    expect(safe).not.toMatch(/onerror|javascript:|<script|<svg/i);
    db.getNewsArticleById.mockResolvedValue({
      ...article,
      title: "</script><script>alert(2)</script>",
      content,
    });
    const page = await renderSeoPage(template, "/articles/42", req());
    expect(jsonLd(page.html).headline).toBe(
      "</script><script>alert(2)</script>"
    );
    expect(page.html).not.toContain("<script>alert(2)</script>");
  });
});
