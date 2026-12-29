import { beforeEach, describe, expect, it, vi } from "vitest";
import { SignJWT } from "jose";
import express from "express";
import { createExpressMiddleware } from "@trpc/server/adapters/express";
import { createTRPCClient, httpLink } from "@trpc/client";
import superjson from "superjson";
import { createServer } from "node:http";
import { createContext } from "./_core/context";
import { createRpcGuard, installSecurityHeaders } from "./_core/httpSecurity";
import type { AppRouter } from "./routers";
import { COOKIE_NAME } from "../shared/const";
import type { TrpcContext } from "./_core/context";
import { appRouter } from "./routers";
import { sdk } from "./_core/sdk";
import { ENV } from "./_core/env";
import { hashRecoveryToken, hashVerifiedPassword, isVerifiedPasswordHash, verifyAccountPassword } from "./_core/accountSecurity";

const mock = vi.hoisted(() => ({
  reserveNewAccount: vi.fn(), getRecoverableUserByEmail: vi.fn(),
  shouldAllowPasswordResetRequest: vi.fn(), createPasswordResetToken: vi.fn(),
  invalidatePasswordResetToken: vi.fn(), completeVerifiedPasswordReset: vi.fn(),
  getLoginRateLimit: vi.fn(), getUserCredentialByEmail: vi.fn(),
  getUserCredentialByUserId: vi.fn(), getUserById: vi.fn(), getUserByOpenId: vi.fn(),
  recordFailedLoginAttempt: vi.fn(), clearLoginFailures: vi.fn(), updateUserLastSignedIn: vi.fn(),
  sendPasswordResetEmail: vi.fn(), isAccountEmailConfigured: vi.fn(),
}));
vi.mock("./db", async imp => ({ ...await imp<typeof import("./db")>(), ...mock }));
vi.mock("./_core/resendEmail", async imp => ({
  ...await imp<typeof import("./_core/resendEmail")>(),
  sendPasswordResetEmail: mock.sendPasswordResetEmail,
  isAccountEmailConfigured: mock.isAccountEmailConfigured,
}));

const user = { id: 42, openId: "legacy-id", email: "owner@example.test", name: "Owner", role: "admin" as const, loginMethod: "legacy", isMuted: false, avatarUrl: null, profileBio: null, createdAt: new Date(), updatedAt: new Date(), lastSignedIn: new Date() };
const request = { email: "OWNER@example.test", turnstileToken: "synthetic-test" };
const legacyHash = "scrypt:" + "a".repeat(32) + ":" + "b".repeat(128);
const newHash = hashVerifiedPassword("verified-password");
const createCaller = () => {
  const cookie = vi.fn();
  return { cookie, caller: appRouter.createCaller({
    user: null,
    req: { hostname: "rtsg.org", protocol: "https", headers: {} },
    res: { cookie },
  } as unknown as TrpcContext) };
};
beforeEach(() => {
  vi.resetAllMocks();
  vi.stubEnv("TURNSTILE_SECRET", "");
  vi.stubEnv("PASSWORD_RESET_BASE_URL", "https://rtsg.org");
  ENV.cookieSecret = "unit-test-only-session-secret";
  mock.isAccountEmailConfigured.mockReturnValue(true);
  mock.shouldAllowPasswordResetRequest.mockResolvedValue(true);
  mock.sendPasswordResetEmail.mockResolvedValue({ id: "synthetic-id" });
  mock.getLoginRateLimit.mockResolvedValue(null);
  mock.getUserById.mockResolvedValue(user);
  mock.getUserByOpenId.mockResolvedValue(user);
});
describe("registration takeover regression", () => {
  it("never issues a session or a password to an existing email", async () => {
    mock.reserveNewAccount.mockResolvedValue(null);
    const { caller, cookie } = createCaller();
    const result = await caller.auth.register({ ...request, name: "Impostor", password: "chosen-password" });
    expect(result.success).toBe(true);
    expect(mock.reserveNewAccount).toHaveBeenCalledWith({ name: "Impostor", email: user.email });
    expect(mock.createPasswordResetToken).not.toHaveBeenCalled();
    expect(mock.sendPasswordResetEmail).not.toHaveBeenCalled();
    expect(cookie).not.toHaveBeenCalled();
  });
  it("new signups send a verification link, never create a session from a submitted password", async () => {
    mock.reserveNewAccount.mockResolvedValue({ ...user, role: "user", loginMethod: "email-pending" });
    const { caller, cookie } = createCaller();
    await caller.auth.register({ ...request, name: "New account", password: "untrusted-password" });
    expect(cookie).not.toHaveBeenCalled();
    const mail = mock.sendPasswordResetEmail.mock.calls[0][0];
    expect(mail.setup).toBe(true);
    expect(mail.email).toBe(user.email);
    const url = new URL(mail.resetUrl);
    expect(url.origin).toBe("https://rtsg.org");
    expect(url.search).toBe("");
    const token = new URLSearchParams(url.hash.slice(1)).get("token")!;
    expect(token).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(mock.createPasswordResetToken).toHaveBeenCalledWith(expect.objectContaining({ userId: user.id, tokenHash: hashRecoveryToken(token), email: user.email }));
    expect(mock.createPasswordResetToken.mock.calls[0][0]).not.toHaveProperty("token");
  });
});
describe("verified password recovery", () => {
  it("sends a reset link for a legacy user even when no credential exists", async () => {
    mock.getRecoverableUserByEmail.mockResolvedValue(user);
    const { caller } = createCaller();
    await caller.auth.requestPasswordReset(request);
    expect(mock.sendPasswordResetEmail).toHaveBeenCalledWith(expect.objectContaining({ email: user.email, setup: false }));
    expect(mock.getUserCredentialByEmail).not.toHaveBeenCalled();
  });
  it("does not disclose nonexistence or delivery failure and invalidates the failed link", async () => {
    const { caller } = createCaller();
    mock.getRecoverableUserByEmail.mockResolvedValueOnce(null);
    const missing = await caller.auth.requestPasswordReset(request);
    mock.getRecoverableUserByEmail.mockResolvedValueOnce(user);
    mock.sendPasswordResetEmail.mockRejectedValueOnce(new Error("synthetic provider error"));
    const failed = await caller.auth.requestPasswordReset(request);
    expect(failed).toEqual(missing);
    expect(mock.invalidatePasswordResetToken).toHaveBeenCalledWith(mock.createPasswordResetToken.mock.calls[0][0].tokenHash);
  });
  it("returns a service outage for all addresses if the provider is unconfigured", async () => {
    mock.isAccountEmailConfigured.mockReturnValue(false);
    await expect(createCaller().caller.auth.requestPasswordReset(request)).rejects.toMatchObject({ code: "SERVICE_UNAVAILABLE" });
    expect(mock.getRecoverableUserByEmail).not.toHaveBeenCalled();
  });
  it("rejects invalid/used links and hashes passwords only in the verified consumption callback", async () => {
    const { caller } = createCaller();
    const token = "x".repeat(43);
    mock.completeVerifiedPasswordReset.mockResolvedValueOnce(false);
    await expect(caller.auth.confirmPasswordReset({ token, password: "new-password" })).rejects.toMatchObject({ code: "BAD_REQUEST" });
    mock.completeVerifiedPasswordReset.mockImplementationOnce(async (_hash, makeHash) => {
      expect(_hash).toBe(hashRecoveryToken(token));
      expect(isVerifiedPasswordHash(makeHash())).toBe(true);
      return true;
    });
    await expect(caller.auth.confirmPasswordReset({ token, password: "new-password" })).resolves.toEqual({ success: true });
  });
});
describe("credential-bound sessions", () => {
  it("rejects legacy credentials and accepts a verified password", async () => {
    const { caller, cookie } = createCaller();
    mock.getUserCredentialByEmail.mockResolvedValueOnce({ userId: user.id, email: user.email, passwordHash: legacyHash });
    await expect(caller.auth.login({ ...request, password: "verified-password" })).rejects.toMatchObject({ code: "UNAUTHORIZED" });
    expect(cookie).not.toHaveBeenCalled();
    mock.getUserCredentialByEmail.mockResolvedValueOnce({ userId: user.id, email: user.email, passwordHash: newHash });
    await expect(caller.auth.login({ ...request, password: "verified-password" })).resolves.toMatchObject({ success: true });
    expect(cookie).toHaveBeenCalledTimes(1);
    expect(verifyAccountPassword("wrong-password", newHash)).toBe(false);
  });
  it("authenticates the very cookie issued by successful login despite a stale old cookie", async () => {
    mock.getUserCredentialByEmail.mockResolvedValue({ userId: user.id, email: user.email, passwordHash: newHash });
    mock.getUserCredentialByUserId.mockResolvedValue({ userId: user.id, email: user.email, passwordHash: newHash });
    const { caller, cookie } = createCaller();
    await caller.auth.login({ ...request, password: "verified-password" });
    const [name, value, options] = cookie.mock.calls[0];
    expect(name).toBe(COOKIE_NAME);
    expect(options).toMatchObject({ httpOnly: true, secure: true, domain: undefined });
    const req = { headers: { cookie: `app_session_id=stale; ${name}=${value}` } } as TrpcContext["req"];
    expect(await sdk.authenticateRequest(req)).toEqual(user);
  });
  it("round-trips a successful login through the real HTTP RPC guard and auth.me", async () => {
    mock.getUserCredentialByEmail.mockResolvedValue({ userId: user.id, email: user.email, passwordHash: newHash });
    mock.getUserCredentialByUserId.mockResolvedValue({ userId: user.id, email: user.email, passwordHash: newHash });
    const app = express();
    installSecurityHeaders(app);
    app.use("/api/trpc", createRpcGuard(() => false), createExpressMiddleware({ router: appRouter, createContext }));
    const server = createServer(app);
    await new Promise<void>((resolve, reject) => {
      server.once("error", reject);
      server.listen(0, "127.0.0.1", resolve);
    });
    try {
      const address = server.address();
      if (!address || typeof address === "string") throw new Error("Test server unavailable");
      let cookie = "app_session_id=stale";
      let lastSetCookie = "";
      let cacheControl = "";
      const client = createTRPCClient<AppRouter>({
        links: [httpLink({
          url: `http://127.0.0.1:${address.port}/api/trpc`,
          transformer: superjson,
          fetch: async (input, init) => {
            const headers = new Headers(init?.headers);
            headers.set("origin", "https://rtsg.org");
            headers.set("x-forwarded-proto", "https");
            headers.set("cookie", cookie);
            const response = await fetch(input, { ...init, headers });
            cacheControl = response.headers.get("cache-control") ?? "";
            const setCookie = response.headers.get("set-cookie");
            if (setCookie) {
              lastSetCookie = setCookie;
              cookie += `; ${setCookie.split(";")[0]}`;
            }
            return response;
          },
        })],
      });
      expect(await client.auth.login.mutate({ ...request, password: "verified-password" })).toMatchObject({ success: true });
      expect(lastSetCookie).toContain("HttpOnly");
      expect(lastSetCookie).toContain("Secure");
      expect(lastSetCookie).not.toMatch(/Domain=/i);
      expect(await client.auth.me.query()).toMatchObject({ id: user.id, email: user.email });
      expect(cacheControl).toBe("private, no-store");
    } finally {
      server.closeAllConnections();
      await new Promise<void>(resolve => server.close(() => resolve()));
    }
  });
  it("invalidates old signed cookies and revokes every session after password replacement", async () => {
    const old = await new SignJWT({ openId: user.openId, name: user.name })
      .setProtectedHeader({ alg: "HS256" }).setExpirationTime("1h")
      .sign(new TextEncoder().encode(ENV.cookieSecret));
    expect(await sdk.verifySession(old)).toBeNull();
    const fresh = await sdk.createSessionToken(user.openId, { passwordHash: newHash });
    const req = { headers: { cookie: `${COOKIE_NAME}=${fresh}` } } as TrpcContext["req"];
    mock.getUserCredentialByUserId.mockResolvedValue({ userId: user.id, email: user.email, passwordHash: newHash });
    expect(await sdk.authenticateRequest(req)).toEqual(user);
    mock.getUserCredentialByUserId.mockResolvedValue({ userId: user.id, email: user.email, passwordHash: hashVerifiedPassword("another-password") });
    await expect(sdk.authenticateRequest(req)).rejects.toThrow("Session expired");
  });
});
