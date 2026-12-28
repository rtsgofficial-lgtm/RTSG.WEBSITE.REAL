import {
  randomBytes,
  scrypt as scryptCallback,
  timingSafeEqual,
  createHash,
} from "node:crypto";
import { promisify } from "node:util";
import { eq } from "drizzle-orm";
import { TRPCError } from "@trpc/server";
import { getDb } from "../db";
import {
  archiveAudit,
  archiveGrants,
  archiveRateLimits,
  archiveSubscriptions,
  siteSettings,
  type User,
} from "../../drizzle/schema";
import { ENV } from "../_core/env";

const scrypt = promisify(scryptCallback);
export const POLICY_KEY = "archiveCodePolicy";
export type CodePolicy = { enabled: boolean; hash: string };
export async function database() {
  const db = await getDb();
  if (!db)
    throw new TRPCError({
      code: "SERVICE_UNAVAILABLE",
      message: "Archive database is unavailable",
    });
  return db;
}
export function parsePolicy(value?: string): CodePolicy {
  try {
    const policy = JSON.parse(value || "{}");
    return {
      enabled: policy.enabled === true,
      hash: typeof policy.hash === "string" ? policy.hash : "",
    };
  } catch {
    return { enabled: false, hash: "" };
  }
}
export async function getCodePolicy() {
  const db = await database();
  const [row] = await db
    .select()
    .from(siteSettings)
    .where(eq(siteSettings.key, POLICY_KEY));
  return parsePolicy(row?.value);
}
export const isStaff = (user: Pick<User, "role"> | null) =>
  user?.role === "admin" || user?.role === "moderator";
export function evaluateAccess(
  user: Pick<User, "role"> | null,
  codeEnabled: boolean,
  grant: { revoked: boolean } | undefined,
  subscriptions: { status: string; paidUntil: Date | null }[],
  now = Date.now()
) {
  if (!user) return false;
  return (
    isStaff(user) ||
    (codeEnabled && !!grant && !grant.revoked) ||
    subscriptions.some(
      s =>
        ["active", "past_due"].includes(s.status) &&
        !!s.paidUntil &&
        s.paidUntil.getTime() > now
    )
  );
}
export async function accessStatus(user: User | null) {
  const db = await database();
  const policy = await getCodePolicy();
  const [grants, subscriptions] = user
    ? await Promise.all([
        db
          .select()
          .from(archiveGrants)
          .where(eq(archiveGrants.userId, user.id)),
        db
          .select()
          .from(archiveSubscriptions)
          .where(eq(archiveSubscriptions.userId, user.id)),
      ])
    : [[], []];
  return {
    authenticated: !!user,
    userId: user?.id ?? null,
    allowed: evaluateAccess(
      user,
      policy.enabled && !!policy.hash,
      grants[0],
      subscriptions
    ),
    canManage: isStaff(user),
    codeEnabled: policy.enabled && !!policy.hash,
    codeGranted: !!grants[0] && !grants[0].revoked,
    subscriptions: subscriptions.map(s => ({
      status: s.status,
      paidUntil: s.paidUntil,
    })),
  };
}
export async function requireAccess(user: User | null) {
  if (!(await accessStatus(user)).allowed)
    throw new TRPCError({
      code: "FORBIDDEN",
      message: "Valid archive clearance required",
    });
}
export function requireStaff(user: User | null) {
  if (!user || !isStaff(user))
    throw new TRPCError({
      code: "FORBIDDEN",
      message: "Archive operator access required",
    });
  return user;
}
export async function hashCode(code: string) {
  const salt = randomBytes(16).toString("hex");
  return `scrypt:${salt}:${((await scrypt(code, salt, 64)) as Buffer).toString("hex")}`;
}
export async function verifyCode(code: string, stored: string) {
  const [scheme, salt, hash] = stored.split(":");
  if (scheme !== "scrypt" || !salt || !/^[a-f0-9]{128}$/.test(hash || ""))
    return false;
  const actual = (await scrypt(code, salt, 64)) as Buffer;
  return timingSafeEqual(actual, Buffer.from(hash, "hex"));
}
export async function audit(actor: string, action: string, target: string) {
  await (await database())
    .insert(archiveAudit)
    .values({ actor, action, target });
}
export function assertSameOrigin(req: { headers: Record<string, unknown> }) {
  const origin = req.headers.origin;
  if (
    req.headers["sec-fetch-site"] === "cross-site" ||
    (origin &&
      origin !== ENV.siteUrl &&
      !(
        process.env.NODE_ENV === "development" &&
        /^http:\/\/localhost:\d+$/.test(String(origin))
      ))
  ) {
    throw new TRPCError({
      code: "FORBIDDEN",
      message: "Cross-site archive requests are not allowed",
    });
  }
}
// Persistent, atomic rate limits work across restarts and multiple server processes.
export async function consumeAttempt(
  key: string,
  max = 5,
  windowMs = 15 * 60_000
) {
  const db = await database();
  const digest = createHash("sha256").update(key).digest("hex");
  const allowed = await db.transaction(async tx => {
    await tx
      .insert(archiveRateLimits)
      .values({ key: digest, attempts: 0, windowStart: new Date() })
      .onDuplicateKeyUpdate({ set: { key: digest } });
    const [row] = await tx
      .select()
      .from(archiveRateLimits)
      .where(eq(archiveRateLimits.key, digest))
      .for("update");
    const reset = Date.now() - row.windowStart.getTime() >= windowMs;
    if (!reset && row.attempts >= max) return false;
    await tx
      .update(archiveRateLimits)
      .set({
        attempts: reset ? 1 : row.attempts + 1,
        windowStart: reset ? new Date() : row.windowStart,
      })
      .where(eq(archiveRateLimits.key, digest));
    return true;
  });
  if (!allowed)
    throw new TRPCError({
      code: "TOO_MANY_REQUESTS",
      message: "Too many attempts. Try again later.",
    });
}
export async function redeemCode(userId: number, code: string, ip: string) {
  await consumeAttempt(`code:user:${userId}`);
  await consumeAttempt(`code:ip:${ip}`, 20);
  const db = await database();
  await db.transaction(async tx => {
    // Serialize redemptions with admin toggles/rotations. A disabled policy never grants access.
    const [row] = await tx
      .select()
      .from(siteSettings)
      .where(eq(siteSettings.key, POLICY_KEY))
      .for("update");
    const policy = parsePolicy(row?.value);
    if (!policy.enabled || !policy.hash)
      throw new TRPCError({
        code: "FORBIDDEN",
        message: "Code access is disabled",
      });
    if (!(await verifyCode(code, policy.hash)))
      throw new TRPCError({
        code: "BAD_REQUEST",
        message: "Authorization code not accepted",
      });
    const [existing] = await tx
      .select()
      .from(archiveGrants)
      .where(eq(archiveGrants.userId, userId))
      .for("update");
    if (existing?.revoked)
      throw new TRPCError({
        code: "FORBIDDEN",
        message: "Your code clearance was revoked. Contact an administrator.",
      });
    await tx
      .insert(archiveGrants)
      .values({ userId })
      .onDuplicateKeyUpdate({ set: { userId } });
    await tx.insert(archiveAudit).values({
      actor: String(userId),
      action: "code.redeemed",
      target: String(userId),
    });
  });
}
export async function updatePolicy(
  actor: string,
  enabled: boolean,
  newCode?: string
) {
  const hash = newCode ? await hashCode(newCode) : undefined;
  const db = await database();
  await db.transaction(async tx => {
    await tx
      .insert(siteSettings)
      .values({
        key: POLICY_KEY,
        value: JSON.stringify({ enabled: false, hash: "" }),
      })
      .onDuplicateKeyUpdate({ set: { key: POLICY_KEY } });
    const [row] = await tx
      .select()
      .from(siteSettings)
      .where(eq(siteSettings.key, POLICY_KEY))
      .for("update");
    const policy = parsePolicy(row.value);
    if (hash) policy.hash = hash;
    if (enabled && !policy.hash)
      throw new TRPCError({
        code: "BAD_REQUEST",
        message: "Set an authorization code before enabling code access",
      });
    policy.enabled = enabled;
    await tx
      .update(siteSettings)
      .set({ value: JSON.stringify(policy) })
      .where(eq(siteSettings.key, POLICY_KEY));
    await tx.insert(archiveAudit).values({
      actor,
      action: hash
        ? "code.rotated"
        : enabled
          ? "code.enabled"
          : "code.disabled",
      target: "code-policy",
    });
  });
}
