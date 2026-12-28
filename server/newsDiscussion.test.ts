import { beforeEach, describe, expect, it, vi } from "vitest";
import { appRouter } from "./routers";
import { newsDiscussionReturnPath } from "../shared/newsDiscussion";
import type { TrpcContext } from "./_core/context";

const db = vi.hoisted(() => ({
  getNewsArticles: vi.fn(),
  getFeaturedNewsArticle: vi.fn(),
  getBreakingNewsArticle: vi.fn(),
  getBreakingNewsArticleId: vi.fn(),
  getNewsArticleById: vi.fn(),
  incrementNewsArticleView: vi.fn(),
  getNewsComments: vi.fn(),
  createNewsComment: vi.fn(),
  getNewsCommentById: vi.fn(),
  deleteNewsComment: vi.fn(),
  isUserMuted: vi.fn(),
  createAdminActionLog: vi.fn(),
}));
vi.mock("./db", async importOriginal => ({
  ...await importOriginal<typeof import("./db")>(),
  ...db,
}));

const article = { id: 12, title: "News story", content: "<p>Report</p>", commentCount: 2, viewCount: 120, isPublished: true, status: "published" };
function caller(role?: "user" | "moderator" | "admin", id = 31) {
  const now = new Date();
  return appRouter.createCaller({
    user: role ? { id, openId: "discussion-test", role, name: "Reader", email: "reader@example.test", isMuted: false, createdAt: now, updatedAt: now, lastSignedIn: now } : null,
    req: { hostname: "news.rtsg.org", protocol: "https", headers: {} },
    res: {},
  } as TrpcContext);
}
const comment = { id: 9, articleId: 12, authorId: 31, content: "An informative article.", createdAt: new Date() };
const submission = { articleId: 12, content: "  An informative article.  ", turnstileToken: "test-token" };

beforeEach(() => {
  vi.resetAllMocks();
  db.getNewsArticles.mockResolvedValue([article]);
  db.getFeaturedNewsArticle.mockResolvedValue(article);
  db.getBreakingNewsArticle.mockResolvedValue(article);
  db.getBreakingNewsArticleId.mockResolvedValue(null);
  db.getNewsArticleById.mockResolvedValue(article);
  db.getNewsComments.mockResolvedValue([comment]);
  db.createNewsComment.mockResolvedValue(9);
  db.getNewsCommentById.mockResolvedValue(comment);
  db.isUserMuted.mockResolvedValue(false);
});

describe("News analytics privacy", () => {
  it("keeps views out of public list, detail, and featured responses", async () => {
    const publicCaller = caller();
    const [listed] = await publicCaller.news.list();
    const detail = await publicCaller.news.getById({ id: 12 });
    const featured = await publicCaller.news.getFeatured();
    const breaking = await publicCaller.news.getBreaking();
    for (const item of [listed, detail, featured, breaking]) {
      expect(item).not.toHaveProperty("viewCount");
      expect(item).toHaveProperty("commentCount", 2);
    }
  });
  it("exposes views to administrators only", async () => {
    await expect(caller().news.adminList()).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(caller("user").news.adminList()).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(caller("moderator").news.adminList()).rejects.toMatchObject({ code: "FORBIDDEN" });
    expect(await caller("admin").news.adminList()).toEqual([{ ...article, isBreaking: false }]);
    expect(db.getNewsArticles).toHaveBeenCalledWith({ includeUnpublished: true, limit: 100, offset: 0 });
  });
  it("accepts anonymous article visits without returning analytics", async () => {
    await expect(caller().news.recordView({ id: 12 })).resolves.toEqual({ success: true });
    expect(db.incrementNewsArticleView).toHaveBeenCalledWith(12);
    await expect(caller().news.recordView({ id: 0 })).rejects.toMatchObject({ code: "BAD_REQUEST" });
  });
});

describe("News discussion", () => {
  it("allows anyone to read published discussions", async () => {
    expect(await caller().news.comments.list({ articleId: 12 })).toEqual({ items: [comment], nextOffset: null });
    expect(db.getNewsComments).toHaveBeenCalledWith(12, 0, 51);
  });
  it("paginates discussions without exposing unpublished comments", async () => {
    db.getNewsComments.mockResolvedValue(Array.from({ length: 51 }, (_, id) => ({ ...comment, id })));
    expect(await caller().news.comments.list({ articleId: 12, offset: 50 })).toMatchObject({ nextOffset: 100 });
    db.getNewsArticleById.mockResolvedValue(undefined);
    await expect(caller().news.comments.list({ articleId: 99 })).rejects.toMatchObject({ code: "NOT_FOUND" });
  });
  it("requires a signed-in account to post and uses its ID rather than a supplied author", async () => {
    await expect(caller().news.comments.create(submission)).rejects.toMatchObject({ code: "UNAUTHORIZED" });
    await expect(caller("user").news.comments.create(submission)).resolves.toEqual({ success: true });
    expect(db.createNewsComment).toHaveBeenCalledWith(12, 31, "An informative article.");
  });
  it("rejects blank or too-long text, muted accounts, and unpublished stories", async () => {
    const reader = caller("user");
    await expect(reader.news.comments.create({ ...submission, content: " " })).rejects.toMatchObject({ code: "BAD_REQUEST" });
    await expect(reader.news.comments.create({ ...submission, content: "x".repeat(3001) })).rejects.toMatchObject({ code: "BAD_REQUEST" });
    db.isUserMuted.mockResolvedValue(true);
    await expect(reader.news.comments.create(submission)).rejects.toMatchObject({ code: "FORBIDDEN" });
    db.isUserMuted.mockResolvedValue(false);
    db.getNewsArticleById.mockResolvedValue(undefined);
    await expect(reader.news.comments.create(submission)).rejects.toMatchObject({ code: "NOT_FOUND" });
    expect(db.createNewsComment).not.toHaveBeenCalled();
  });
  it("only permits comment owners or staff to delete", async () => {
    await expect(caller().news.comments.delete({ id: 9 })).rejects.toMatchObject({ code: "UNAUTHORIZED" });
    await expect(caller("user", 32).news.comments.delete({ id: 9 })).rejects.toMatchObject({ code: "FORBIDDEN" });
    expect(db.deleteNewsComment).not.toHaveBeenCalled();
    await expect(caller("user").news.comments.delete({ id: 9 })).resolves.toEqual({ success: true });
    await expect(caller("moderator", 32).news.comments.delete({ id: 9 })).resolves.toEqual({ success: true });
    expect(db.deleteNewsComment).toHaveBeenCalledTimes(2);
  });
});

describe("Discussion account return path", () => {
  it("accepts only expected same-origin news discussion paths", () => {
    expect(newsDiscussionReturnPath("/articles/12/story-title#news-comments", true)).toBe("/articles/12/story-title#news-comments");
    expect(newsDiscussionReturnPath("/news/articles/12/story-title#news-comments", false)).toBe("/news/articles/12/story-title#news-comments");
    for (const path of ["//evil.example/articles/12#news-comments", "https://evil.example", "/articles/12#news-comments", "/news/articles/12?x=bad#news-comments", "/admin/dashboard"]) {
      expect(newsDiscussionReturnPath(path, false)).toBeNull();
    }
  });
});
