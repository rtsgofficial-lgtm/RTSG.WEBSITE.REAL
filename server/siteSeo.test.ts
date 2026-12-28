import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Express, Request } from "express";
import superjson from "superjson";
import { registerSeoRoutes, renderSeoPage } from "./_core/seo";
import { ABOUT_CHAPTERS } from "@shared/aboutChapters";
import { ABOUT_INTRO_PARAGRAPHS } from "@shared/aboutIntro";
import { HOME_PLATFORM_COPY, RTSG_DESCRIPTION, RTSG_SOCIALS } from "@shared/siteIdentity";
import { escapeHtml } from "./_core/newsHtml";
import { parse } from "parse5";

const db = vi.hoisted(() => ({
  getArticleById: vi.fn(), getArticles: vi.fn(), getNewsArticleById: vi.fn(),
  getNewsArticles: vi.fn(), getFeaturedNewsArticle: vi.fn(), getBreakingNewsArticle: vi.fn(), getNewsSitemapEntries: vi.fn(),
  isUnderConstruction: vi.fn(), getPageBySlug: vi.fn(), getPdfResources: vi.fn(),
}));
vi.mock("./db", () => db);

const template = '<html lang="en"><head><title>RTSG</title><link rel="canonical" href="https://rtsg.org/"></head><body><div id="root"></div></body></html>';
function req(host = "rtsg.org", userAgent = "Mozilla/5.0") {
  return {
    hostname: host, protocol: "https", headers: {"user-agent": userAgent},
    get: (name: string) => name === "host" ? host : undefined,
  } as unknown as Request;
}
function rawBody(html: string) {
  return html.slice(html.indexOf("<body>"));
}
function scriptData(html: string, id: string) {
  const match = html.match(new RegExp(`<script[^>]*id="${id}">([^]*?)</script>`));
  return match?.[1];
}
function ld(html: string) {
  return JSON.parse(scriptData(html, "rtsg-seo-jsonld")!);
}
function bootstrap(html: string) {
  return superjson.parse<any>(scriptData(html, "rtsg-public-bootstrap")!);
}
beforeEach(() => {
  vi.resetAllMocks();
  db.isUnderConstruction.mockResolvedValue(false);
  db.getArticles.mockResolvedValue([]);
  db.getPageBySlug.mockResolvedValue(undefined);
  db.getPdfResources.mockResolvedValue([]);
});

describe("RTSG public search visibility", () => {
  it("provides identical, crawlable home HTML to regular browsers and Googlebot or AI crawlers", async () => {
    const browser = await renderSeoPage(template, "/", req());
    expect(browser.status).toBe(200);
    for (const agent of ["Googlebot", "Google-Extended", "OAI-SearchBot"]) {
      const crawler = await renderSeoPage(template, "/", req("rtsg.org", agent));
      expect(crawler).toEqual(browser);
    }
    expect(rawBody(browser.html)).toContain("<h1>RTSG</h1>");
    expect(rawBody(browser.html)).toContain('href="/about"');
    expect(rawBody(browser.html)).toContain('href="https://news.rtsg.org/"');
    for (const platform of HOME_PLATFORM_COPY) {
      expect(rawBody(browser.html)).toContain(escapeHtml(platform.description));
      expect(rawBody(browser.html)).toContain(escapeHtml(platform.href));
    }
    expect(browser.html).toContain(escapeHtml(RTSG_DESCRIPTION));
    expect(bootstrap(browser.html)).toEqual({ constructionMode: false });
    const schema = ld(browser.html);
    expect(schema["@graph"]).toEqual(expect.arrayContaining([
      expect.objectContaining({
        "@type": "Organization", "@id": "https://rtsg.org/#organization",
        sameAs: expect.arrayContaining([RTSG_SOCIALS.youtube, RTSG_SOCIALS.substack, RTSG_SOCIALS.twitter, RTSG_SOCIALS.patreon]),
      }),
      expect.objectContaining({"@type":"WebSite", url: "https://rtsg.org/"}),
    ]));
  });

  it("renders the complete About introduction, all chapters and their real links without JavaScript", async () => {
    const p = await renderSeoPage(template, "/about/", req("www.rtsg.org"));
    expect(p.status).toBe(200);
    expect(p.html.match(/rel="canonical"/g)).toHaveLength(1);
    expect(p.html).toContain('rel="canonical" href="https://rtsg.org/about"');
    expect(rawBody(p.html)).toContain("<h1>About RTSG</h1>");
    for (const paragraph of ABOUT_INTRO_PARAGRAPHS) {
      expect(rawBody(p.html)).toContain(escapeHtml(paragraph));
    }
    for (const chapter of ABOUT_CHAPTERS) {
      expect(rawBody(p.html)).toContain(escapeHtml(chapter.description));
      expect(rawBody(p.html)).toContain(`href="${escapeHtml(chapter.href)}"`);
    }
    expect(db.getPageBySlug).toHaveBeenCalledWith("about-editorial");
    expect(ld(p.html)).toMatchObject({"@type": "AboutPage", mainEntity: {"@id":"https://rtsg.org/#organization"}});
    expect(bootstrap(p.html)).toMatchObject({ constructionMode: false, aboutIntro: null });
  });

  it("keeps the CMS About revision authoritative and safely renders markdown links, emphasis and text", async () => {
    const intro = {
      title: "About RTSG – updated",
      content: "New **editorial mission** and [our publication](https://www.media.rtsg.org).\n\n<script>alert('bad')</script><img src=x onerror=alert(1)>",
    };
    db.getPageBySlug.mockResolvedValue(intro);
    const page = await renderSeoPage(template, "/about", req());
    expect(rawBody(page.html)).toContain("<strong>editorial mission</strong>");
    expect(rawBody(page.html)).toContain('href="https://www.media.rtsg.org"');
    expect(rawBody(page.html)).not.toMatch(/<script>|onerror=/);
    expect(rawBody(page.html)).not.toContain(ABOUT_INTRO_PARAGRAPHS[0]);
    expect(bootstrap(page.html).aboutIntro).toEqual(intro);
    expect(parse(page.html)).toBeTruthy();
  });

  it("does not expose maintenance-gated content or the restricted archive; News stays independent", async () => {
    db.isUnderConstruction.mockResolvedValue(true);
    db.getNewsArticles.mockResolvedValue([]);
    db.getFeaturedNewsArticle.mockResolvedValue(undefined);
    for (const path of ["/", "/about", "/articles", "/articles/12", "/contact"]) {
      const p = await renderSeoPage(template, path, req());
      expect(p.status).toBe(503);
      expect(rawBody(p.html)).not.toContain(ABOUT_INTRO_PARAGRAPHS[0]);
      expect(rawBody(p.html)).toContain("Under Construction");
      expect(bootstrap(p.html).constructionMode).toBe(true);
    }
    expect(db.getPageBySlug).not.toHaveBeenCalled();
    expect(db.getArticleById).not.toHaveBeenCalled();
    const archive = await renderSeoPage(template, "/archive/a", req());
    expect(archive.html).toContain("noindex, nofollow, noarchive");
    expect(rawBody(archive.html)).not.toContain("rtsg-initial-page");
    expect((await renderSeoPage(template, "/", req("news.rtsg.org"))).status).toBe(200);
  });

  it("renders published community content but never drafts or arbitrary paths", async () => {
    const date = new Date("2026-12-26T00:00:00Z");
    db.getArticleById.mockResolvedValue({
      id: 7, title: "Published essay", content: "<p>Essay text.</p><script>bad()</script>",
      authorName: "RTSG", coverImageUrl: null, isPublished: true, createdAt: date, updatedAt: date,
    });
    const p = await renderSeoPage(template, "/articles/7", req());
    expect(p.status).toBe(200);
    expect(rawBody(p.html)).toContain("<p>Essay text.</p>");
    expect(rawBody(p.html)).not.toContain("<script>bad()</script>");
    db.getArticleById.mockResolvedValue({ id: 8, isPublished: false, content: "Private draft contents" });
    const draft = await renderSeoPage(template, "/articles/8", req());
    expect(draft.status).toBe(404);
    expect(draft.html).not.toContain("Private draft contents");
    expect(draft.html).toContain("noindex, nofollow");
    expect((await renderSeoPage(template, "/not-a-real-page", req())).status).toBe(404);
    for (const path of ["/admin/dashboard", "/login", "/forgot-password", "/profile", "/resources/pdf"]) {
      expect((await renderSeoPage(template, path, req())).html).toContain("noindex, nofollow");
    }
  });

  it("keeps a sitemap for important public pages and a separate archive of all published news URLs", async () => {
    const routes = new Map<string, Function>();
    registerSeoRoutes({ get: (path: string, handler: Function) => routes.set(path, handler) } as unknown as Express);
    const res = { type: vi.fn().mockReturnThis(), send: vi.fn().mockReturnThis(), set: vi.fn().mockReturnThis() };
    const next = vi.fn();
    await routes.get("/sitemap.xml")!(req(), res, next);
    const mainXml = res.send.mock.lastCall![0];
    for (const path of ["/", "/about", "/articles", "/resources", "/library", "/contact"]) {
      expect(mainXml).toContain(`<loc>https://rtsg.org${path}</loc>`);
    }
    expect(mainXml).not.toContain("/archive");
    db.getNewsSitemapEntries.mockResolvedValue([{id: 99, title: "Older article", isPublished: true, status: "published", createdAt: new Date("2025-01-01") }]);
    await routes.get("/sitemap.xml")!(req("news.rtsg.org"), res, next);
    expect(res.send.mock.lastCall![0]).toContain("https://news.rtsg.org/articles/99/older-article");
    expect(db.getNewsSitemapEntries).toHaveBeenLastCalledWith();
    expect(next).not.toHaveBeenCalled();
  });
});
