import { beforeEach, describe, expect, it, vi } from "vitest";
import { appRouter } from "./routers";
import type { TrpcContext } from "./_core/context";

const db = vi.hoisted(() => ({
  getNewsArticleById: vi.fn(),
  setFeaturedNewsArticle: vi.fn(),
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
    req: { hostname: "rtsg.org", protocol: "https", headers: {} },
    res: {},
  } as TrpcContext;
  return appRouter.createCaller(context);
}

beforeEach(() => {
  vi.resetAllMocks();
  db.getNewsArticleById.mockResolvedValue({ id: 42, title: "Published report", isPublished: true, status: "published" });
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
