import { describe, expect, it, vi, beforeEach } from "vitest";
import crypto from "node:crypto";
import sharp from "sharp";
import { ADMIN_COOKIE, adminCookieOptions, hashAdminPassword, readAdminToken, verifyAdminPassword } from "./_core/adminSecurity";
import { getSessionCookieOptions } from "./_core/cookies";
import { isTrustedRpcMutation, isTrustedWebOrigin } from "./_core/httpSecurity";
import { COOKIE_NAME } from "../shared/const";
import { safeImage, decodeUpload } from "./_core/safeImage";
import type { TrpcContext } from "./_core/context";
import { appRouter } from "./routers";

const mock = vi.hoisted(() => ({
  getArticleById: vi.fn(),
  getCommentsByArticle: vi.fn(),
  getAdminCredentialByUsername: vi.fn(),
  getAdminLoginRateLimit: vi.fn(),
  clearAdminLoginFailures: vi.fn(),
  upgradeAdminPassword: vi.fn(),
  createAdminActionLog: vi.fn(),
}));
vi.mock("./db", async imp => ({ ...await imp<typeof import("./db")>(), ...mock }));

function caller(headers: Record<string, string> = {}, cookie = vi.fn()) {
  const context = { user: null, req: { headers, hostname: "rtsg.org", protocol: "https" }, res: { cookie, clearCookie: vi.fn() } } as unknown as TrpcContext;
  return { api: appRouter.createCaller(context), cookie };
}
beforeEach(() => {
  vi.resetAllMocks();
  vi.stubEnv("TURNSTILE_SECRET", "");
  mock.getAdminLoginRateLimit.mockResolvedValue(null);
});

describe("administrator credential protection", () => {
  it("uses unique salts and verifies without accepting incorrect or malformed hashes", async () => {
    const one = await hashAdminPassword("a strong synthetic password");
    const two = await hashAdminPassword("a strong synthetic password");
    expect(one).not.toBe(two);
    expect(await verifyAdminPassword("a strong synthetic password", one)).toEqual({ valid: true, needsUpgrade: false });
    expect((await verifyAdminPassword("wrong", one)).valid).toBe(false);
    expect((await verifyAdminPassword("wrong", "invalid")).valid).toBe(false);
  });
  it("rejects anonymous admin setup even if the operator enables bootstrap", async () => {
    vi.stubEnv("ADMIN_BOOTSTRAP_ENABLED", "true");
    await expect(caller().api.adminAuth.setup({ username: "new-admin", password: "a very long test password", turnstileToken: "test" })).rejects.toMatchObject({ code: "FORBIDDEN" });
    vi.unstubAllEnvs();
  });
  it("upgrades a valid legacy password and sends a host-only HttpOnly cookie, never a token in JSON", async () => {
    const password = "synthetic-admin-password";
    const oldHash = crypto.createHash("sha256").update(password).digest("hex");
    mock.getAdminCredentialByUsername.mockResolvedValue({ id: 9, username: "admin-test", passwordHash: oldHash });
    const { api, cookie } = caller();
    const result = await api.adminAuth.login({ username: "admin-test", password, turnstileToken: "test" });
    expect(result).not.toHaveProperty("token");
    expect(mock.upgradeAdminPassword).toHaveBeenCalledWith(9, oldHash, expect.stringMatching(/^admin-scrypt-v1:/));
    const [name, token, options] = cookie.mock.calls[0];
    expect(name).toBe(ADMIN_COOKIE);
    expect(options).toMatchObject({ httpOnly: true, path: "/", sameSite: "strict" });
    expect(options.domain).toBeUndefined();
    expect((await caller({ "x-admin-token": token }).api.adminAuth.verify()).valid).toBe(false);
    expect((await caller({ cookie: `${name}=${token}` }).api.adminAuth.verify()).valid).toBe(true);
    await caller({ cookie: `${name}=${token}` }).api.adminAuth.logout();
    expect((await caller({ cookie: `${name}=${token}` }).api.adminAuth.verify()).valid).toBe(false);
  });
});

describe("request and file protections", () => {
  it("accepts RTSG origins but rejects foreign origins, null origins and cookie-bearing requests with no origin proof", () => {
    expect(isTrustedWebOrigin("https://news.rtsg.org")).toBe(true);
    expect(isTrustedWebOrigin("https://rs.rtsg.org")).toBe(false);
    expect(isTrustedWebOrigin("https://rtsg.org.evil.test")).toBe(false);
    expect(isTrustedRpcMutation({ headers: { origin: "null" } })).toBe(false);
    expect(isTrustedRpcMutation({ headers: { origin: "https://rtsg.org", "sec-fetch-site": "cross-site" } })).toBe(false);
    expect(isTrustedRpcMutation({ headers: { cookie: `${COOKIE_NAME}=mock` } })).toBe(false);
    expect(isTrustedRpcMutation({ headers: { origin: "https://rtsg.org", cookie: `${COOKIE_NAME}=mock` } })).toBe(true);
  });
  it("isolates cookies to a single host", () => {
    const req = { headers: {}, protocol: "https", hostname: "news.rtsg.org" } as TrpcContext["req"];
    expect(getSessionCookieOptions(req)).toMatchObject({ domain: undefined, secure: true, httpOnly: true, sameSite: "lax" });
    expect(adminCookieOptions).not.toHaveProperty("domain");
    expect(readAdminToken({ headers: { "x-admin-token": "a".repeat(64) } })).toBeUndefined();
  });
  it("rejects active content, fake MIME, invalid base64 and oversized data", async () => {
    const fake = Buffer.from("<svg onload='alert(1)'></svg>").toString("base64");
    await expect(safeImage(fake, "image/svg+xml", 256)).rejects.toThrow();
    await expect(safeImage(fake, "image/png", 256)).rejects.toThrow();
    expect(() => decodeUpload("not-base64", 1024)).toThrow();
    expect(() => decodeUpload(Buffer.alloc(12).toString("base64"), 10)).toThrow();
  });
  it("re-encodes a genuine raster image as metadata-stripped, bounded WebP", async () => {
    const raw = await sharp({ create: { width: 300, height: 100, channels: 3, background: "red" } }).png().toBuffer();
    const result = await safeImage(raw.toString("base64"), "image/png", 100);
    expect(await sharp(result).metadata()).toMatchObject({ format: "webp", width: 100, height: 33 });
  });
});

describe("forum draft confidentiality and stored HTML", () => {
  it("sanitizes stored article HTML before it reaches a visitor", async () => {
    mock.getArticleById.mockResolvedValue({ id: 1, isPublished: true, content: '<p>Readable</p><img src=x onerror="alert(1)"><script>alert(2)</script><a href="javascript:alert(3)">link</a>' });
    const result = await caller().api.articles.getById({ id: 1 });
    expect(result?.content).toContain("<p>Readable</p>");
    expect(result?.content).not.toMatch(/onerror|javascript:|<script/);
  });
  it("does not disclose comments on a draft", async () => {
    mock.getArticleById.mockResolvedValue({ id: 1, isPublished: false, authorId: 4 });
    expect(await caller().api.comments.listByArticle({ articleId: 1 })).toEqual([]);
    expect(mock.getCommentsByArticle).not.toHaveBeenCalled();
  });
});
