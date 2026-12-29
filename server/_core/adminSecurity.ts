import crypto from "node:crypto";
import { promisify } from "node:util";
import { parse } from "cookie";
import type { Request } from "express";
import { ENV } from "./env";

const scrypt = promisify(crypto.scrypt);
const hashPattern = /^admin-scrypt-v1:([a-f0-9]{32}):([a-f0-9]{128})$/;
export const ADMIN_SESSION_TTL = 8 * 60 * 60 * 1000;
export const ADMIN_COOKIE = ENV.isProduction ? "__Host-rtsg-admin" : "rtsg-admin-dev";
export const adminCookieOptions = { httpOnly: true, secure: ENV.isProduction, sameSite: "strict" as const, path: "/" };

export async function hashAdminPassword(password: string) {
  const salt = crypto.randomBytes(16).toString("hex");
  const key = (await scrypt(password, salt, 64)) as Buffer;
  return `admin-scrypt-v1:${salt}:${key.toString("hex")}`;
}

export async function verifyAdminPassword(password: string, stored: string) {
  const match = hashPattern.exec(stored);
  if (match) {
    const actual = (await scrypt(password, match[1], 64)) as Buffer;
    return { valid: crypto.timingSafeEqual(actual, Buffer.from(match[2], "hex")), needsUpgrade: false };
  }
  // Migrate existing credentials only after a successful password challenge.
  if (/^[a-f0-9]{64}$/.test(stored)) {
    const actual = crypto.createHash("sha256").update(password).digest();
    return { valid: crypto.timingSafeEqual(actual, Buffer.from(stored, "hex")), needsUpgrade: true };
  }
  return { valid: false, needsUpgrade: false };
}

export function readAdminToken(req: Pick<Request, "headers">) {
  const token = parse(req.headers.cookie || "")[ADMIN_COOKIE];
  return token && /^[a-f0-9]{64}$/.test(token) ? token : undefined;
}
