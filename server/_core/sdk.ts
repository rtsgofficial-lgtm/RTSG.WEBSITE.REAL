import { COOKIE_NAME, ONE_YEAR_MS } from "@shared/const";
import { ForbiddenError } from "@shared/_core/errors";
import { parse as parseCookieHeader } from "cookie";
import type { Request } from "express";
import { SignJWT, jwtVerify } from "jose";
import type { User } from "../../drizzle/schema";
import * as db from "../db";
import { ENV } from "./env";
import { credentialSessionProof, isVerifiedPasswordHash } from "./accountSecurity";
import { timingSafeEqual } from "node:crypto";

const isNonEmptyString = (value: unknown): value is string =>
  typeof value === "string" && value.length > 0;

export type SessionPayload = {
  openId: string;
  name: string;
  credentialProof: string;
};

class LocalAuthService {
  private parseCookies(cookieHeader: string | undefined) {
    if (!cookieHeader) {
      return new Map<string, string>();
    }

    const parsed = parseCookieHeader(cookieHeader);
    return new Map(Object.entries(parsed));
  }

  private getSessionSecret() {
    const secret = ENV.cookieSecret;

    if (!secret) {
      throw new Error("JWT_SECRET is not configured");
    }

    return new TextEncoder().encode(secret);
  }

  async createSessionToken(
    openId: string,
    options: { expiresInMs?: number; name?: string; passwordHash: string }
  ): Promise<string> {
    if (!isVerifiedPasswordHash(options.passwordHash)) throw new Error("Email verification required");
    return this.signSession(
      {
        openId,
        name: options.name || "",
        credentialProof: credentialSessionProof(ENV.cookieSecret, openId, options.passwordHash),
      },
      options
    );
  }

  async signSession(
    payload: SessionPayload,
    options: { expiresInMs?: number } = {}
  ): Promise<string> {
    const issuedAt = Date.now();
    const expiresInMs = options.expiresInMs ?? ONE_YEAR_MS;
    const expirationSeconds = Math.floor((issuedAt + expiresInMs) / 1000);
    const secretKey = this.getSessionSecret();

    return new SignJWT({
      openId: payload.openId,
      name: payload.name,
      credentialProof: payload.credentialProof,
      sessionVersion: 2,
    })
      .setProtectedHeader({ alg: "HS256", typ: "JWT" })
      .setExpirationTime(expirationSeconds)
      .sign(secretKey);
  }

  async verifySession(
    cookieValue: string | undefined | null
  ): Promise<SessionPayload | null> {
    if (!cookieValue) {
      return null;
    }

    try {
      const secretKey = this.getSessionSecret();

      const { payload } = await jwtVerify(cookieValue, secretKey, {
        algorithms: ["HS256"],
      });

      const { openId, name, credentialProof, sessionVersion } = payload as Record<string, unknown>;

      if (sessionVersion !== 2 || !isNonEmptyString(openId) ||
        typeof credentialProof !== "string" || !/^[0-9a-f]{64}$/.test(credentialProof)) {
        return null;
      }

      return {
        openId,
        name: typeof name === "string" ? name : "",
        credentialProof,
      };
    } catch {
      return null;
    }
  }

  async authenticateRequest(req: Request): Promise<User> {
    const cookies = this.parseCookies(req.headers.cookie);
    const sessionCookie = cookies.get(COOKIE_NAME);
    const session = await this.verifySession(sessionCookie);

    if (!session) {
      throw ForbiddenError("Invalid session cookie");
    }

    const user = await db.getUserByOpenId(session.openId);

    if (!user) {
      throw ForbiddenError("User not found");
    }

    const credential = await db.getUserCredentialByUserId(user.id);
    if (!credential || !user.email || credential.email.trim().toLowerCase() !== user.email.trim().toLowerCase() ||
      !isVerifiedPasswordHash(credential.passwordHash)) {
      throw ForbiddenError("Email verification required");
    }
    const expected = credentialSessionProof(ENV.cookieSecret, user.openId, credential.passwordHash);
    if (!timingSafeEqual(Buffer.from(expected, "hex"), Buffer.from(session.credentialProof, "hex"))) {
      throw ForbiddenError("Session expired");
    }
    await db.updateUserLastSignedIn(user.id);

    return user;
  }
}

export const sdk = new LocalAuthService();