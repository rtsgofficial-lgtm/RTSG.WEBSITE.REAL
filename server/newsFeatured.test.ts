import { beforeEach, describe, expect, it, vi } from "vitest";
import { appRouter } from "./routers";
import { resolveNewsPlacements } from "../shared/newsPlacements";
import type { TrpcContext } from "./_core/context";

const db = vi.hoisted(() => ({
  getNewsArticleById: vi.fn(),
  setFeaturedNewsArticle: vi.fn(),
  setBreakingNewsArticle: vi.fn(),
  getBreakingNewsArticle: vi.fn(),
  createNewsArticle: vi.fn(),
  getNewsFeatureOptions: vi.fn(),
  createAdminActionLog: vi.fn(),
}));
vi.mock("./db", async importOriginal => ({
  ...await importOriginal<typeof import("./db")>(),
  ...db,
}));

function caller(role?: "admin" | "user") {
  const now = new Date();
  const context = {
    user: role ? {
      id: 1, openId: "featured-test", name: "Editor", email: "test@example.com",
      role, loginMethod: "manus", createdAt: now, updatedAt: now, lastSignedIn: now,
    } : null,
    req: { hostname: "rtsg.org", protocol: "https", headers: {}, get: (name: string) => name.toLowerCase() === "host" ? "rtsg.org" : undefined },
    res: {},
  } as TrpcContext;
  return appRouter.createCaller(context);
}

beforeEach(() => {
  vi.resetAllMocks();
  db.getNewsArticleById.mockResolvedValue({ id: 42, title: "Published report", isPublished: true, status: "published" });
  db.createNewsArticle.mockResolvedValue(42);
});

describe("Featured News selection", () => {
  it("allows administrators to feature a published article", async () => {
    await expect(caller("admin").news.setFeatured({ id: 42 })).resolves.toEqual({ success: true });
    expect(db.setFeaturedNewsArticle).toHaveBeenCalledWith(42);
  });

  it("clears an explicit selection to return to automatic latest mode", async () => {
    await expect(caller("admin").news.setFeatured({ id: null })).resolves.toEqual({ success: true });
    expect(db.setFeaturedNewsArticle).toHaveBeenCalledWith(null);
    expect(db.getNewsArticleById).not.toHaveBeenCalled();
  });

  it("does not feature drafts, even with inconsistent publication flags", async () => {
    db.getNewsArticleById.mockResolvedValue({ id: 42, title: "Draft", isPublished: true, status: "draft" });
    await expect(caller("admin").news.setFeatured({ id: 42 })).rejects.toMatchObject({ code: "BAD_REQUEST" });
    expect(db.setFeaturedNewsArticle).not.toHaveBeenCalled();
  });

  it("rejects unavailable articles", async () => {
    db.getNewsArticleById.mockResolvedValue(undefined);
    await expect(caller("admin").news.setFeatured({ id: 99 })).rejects.toMatchObject({ code: "NOT_FOUND" });
  });

  it("forbids non-admin users from changing the selection or listing editor options", async () => {
    await expect(caller("user").news.setFeatured({ id: null })).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(caller().news.featureOptions()).rejects.toMatchObject({ code: "FORBIDDEN" });
    expect(db.setFeaturedNewsArticle).not.toHaveBeenCalled();
    expect(db.getNewsFeatureOptions).not.toHaveBeenCalled();
  });

  it("returns the published article selector options to administrators", async () => {
    const options = [{ id: 42, title: "Published report", isFeatured: true }];
    db.getNewsFeatureOptions.mockResolvedValue(options);
    await expect(caller("admin").news.featureOptions()).resolves.toEqual(options);
  });
});

describe("Independent Breaking selection", () => {
  it("pins and clears Breaking without changing Featured", async () => {
    await expect(caller("admin").news.setBreaking({ id: 42 })).resolves.toEqual({ success: true });
    await expect(caller("admin").news.setBreaking({ id: null })).resolves.toEqual({ success: true });
    expect(db.setBreakingNewsArticle.mock.calls).toEqual([[42], [null]]);
    expect(db.setFeaturedNewsArticle).not.toHaveBeenCalled();
    await caller("admin").news.setFeatured({ id: 42 });
    expect(db.setBreakingNewsArticle).toHaveBeenCalledTimes(2);
  });

  it("rejects anonymous and non-admin placement changes", async () => {
    await expect(caller().news.setBreaking({ id: null })).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(caller("user").news.setBreaking({ id: 42 })).rejects.toMatchObject({ code: "FORBIDDEN" });
    expect(db.setBreakingNewsArticle).not.toHaveBeenCalled();
  });

  it("rejects unpublished and missing articles", async () => {
    db.getNewsArticleById.mockResolvedValueOnce({ id: 42, isPublished: true, status: "draft" });
    await expect(caller("admin").news.setBreaking({ id: 42 })).rejects.toMatchObject({ code: "BAD_REQUEST" });
    db.getNewsArticleById.mockResolvedValueOnce(undefined);
    await expect(caller("admin").news.setBreaking({ id: 99 })).rejects.toMatchObject({ code: "NOT_FOUND" });
    expect(db.setBreakingNewsArticle).not.toHaveBeenCalled();
  });

  it("never exposes private view counts or drafts through public Breaking", async () => {
    db.getBreakingNewsArticle.mockResolvedValueOnce({ id: 42, title: "Report", status: "published", isPublished: true, content: "<p>Story</p>", viewCount: 100 });
    expect(await caller().news.getBreaking()).not.toHaveProperty("viewCount");
    db.getBreakingNewsArticle.mockResolvedValueOnce({ id: 42, status: "draft", isPublished: false, content: "<p>Draft</p>" });
    expect(await caller().news.getBreaking()).toBeNull();
  });

  it("allows an editor to assign Breaking on publish, but not when saving a draft", async () => {
    const editor = caller("admin");
    await editor.news.create({ title: "Report", content: "<p>Story</p>", status: "published", isBreaking: true });
    expect(db.setBreakingNewsArticle).toHaveBeenCalledWith(42);
    expect(db.setFeaturedNewsArticle).not.toHaveBeenCalled();
    await editor.news.create({ title: "Draft", content: "<p>Draft</p>", status: "draft", isBreaking: true });
    expect(db.setBreakingNewsArticle).toHaveBeenCalledTimes(1);
  });
});

describe("Automatic homepage placements", () => {
  const recent = { id: 3, publishedAt: "2026-12-28T12:00:00Z" };
  const older = { id: 2, publishedAt: "2026-12-27T12:00:00Z" };
  const old = { id: 1, publishedAt: "2026-12-25T12:00:00Z" };
  it("uses the newest two distinct stories regardless of listing order", () => {
    expect(resolveNewsPlacements([old, recent, older])).toEqual({ breaking: recent, featured: older });
  });
  it("honors each manual choice separately, including a story not in the latest list", () => {
    expect(resolveNewsPlacements([recent, older], old, older)).toEqual({ breaking: old, featured: older });
    expect(resolveNewsPlacements([recent, older], undefined, recent)).toEqual({ breaking: older, featured: recent });
    expect(resolveNewsPlacements([recent, older], recent)).toEqual({ breaking: recent, featured: older });
  });
  it("allows an intentional duplicate pin, and handles an empty or one-story homepage", () => {
    expect(resolveNewsPlacements([recent, older], recent, recent)).toEqual({ breaking: recent, featured: recent });
    expect(resolveNewsPlacements([recent])).toEqual({ breaking: recent, featured: recent });
    expect(resolveNewsPlacements([])).toEqual({ breaking: null, featured: null });
  });
});
