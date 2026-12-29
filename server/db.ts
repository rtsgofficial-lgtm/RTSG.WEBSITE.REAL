import { ABOUT_EDITORIAL_SLUG } from "../shared/aboutIntro";
import { eq, desc, and, sql, or, like, asc, inArray, gte, lte, isNull } from "drizzle-orm";
import { drizzle } from "drizzle-orm/mysql2";
import {
  InsertUser,
  users,
  userCredentials,
  passwordResetTokens,
  loginRateLimits,
  adminLoginRateLimits,
  passwordResetRateLimits,
  adminCredentials,
  adminActionLogs,
  codexPublisherTokens,
  codexPublisherLogs,
  articles,
  newsArticles,
  newsComments,
  comments,
  notifications,
  sitePages,
  contactMessages,
  siteSettings,
  pdfResources,
} from "../drizzle/schema";
import { ENV } from "./_core/env";
import { createHash } from "node:crypto";

let _db: ReturnType<typeof drizzle> | null = null;

export async function getDb() {
  if (!_db && process.env.DATABASE_URL) {
    try {
      _db = drizzle(process.env.DATABASE_URL);
    } catch (error) {
      console.warn("[Database] Failed to connect:", error);
      _db = null;
    }
  }
  return _db;
}

const coreUserSelect = {
  id: users.id,
  openId: users.openId,
  name: users.name,
  email: users.email,
  loginMethod: users.loginMethod,
  role: users.role,
  avatarUrl: users.avatarUrl,
  profileBio: sql<string | null>`NULL`,
  isMuted: users.isMuted,
  createdAt: users.createdAt,
  updatedAt: users.updatedAt,
  lastSignedIn: users.lastSignedIn,
};

function isMissingProfileBioColumnError(error: unknown) {
  const message = String((error as { message?: unknown })?.message ?? error);
  return (
    message.includes("profileBio") &&
    (message.includes("Unknown column") ||
      message.includes("ER_BAD_FIELD_ERROR"))
  );
}

function isMissingAdminSecurityTableError(error: unknown) {
  const parts: string[] = [];
  let current: unknown = error;

  while (current && typeof current === "object") {
    const errorLike = current as {
      message?: unknown;
      code?: unknown;
      sqlMessage?: unknown;
      cause?: unknown;
    };
    parts.push(String(errorLike.message ?? ""));
    parts.push(String(errorLike.code ?? ""));
    parts.push(String(errorLike.sqlMessage ?? ""));
    current = errorLike.cause;
  }

  if (parts.length === 0) {
    parts.push(String(error));
  }

  const message = parts.join(" ");
  return (
    (message.includes("admin_login_rate_limits") ||
      message.includes("admin_action_logs")) &&
    (message.includes("doesn't exist") ||
      message.includes("does not exist") ||
      message.includes("ER_NO_SUCH_TABLE") ||
      message.includes("ER_BAD_TABLE_ERROR") ||
      message.includes("Table") ||
      message.includes("no such table"))
  );
}

// ─── User Helpers ───────────────────────────────────────────────────────────

export async function upsertUser(user: InsertUser): Promise<void> {
  if (!user.openId) {
    throw new Error("User openId is required for upsert");
  }

  const db = await getDb();
  if (!db) {
    console.warn("[Database] Cannot upsert user: database not available");
    return;
  }

  try {
    const values: InsertUser = { openId: user.openId };
    const updateSet: Record<string, unknown> = {};

    const textFields = ["name", "email", "loginMethod"] as const;
    type TextField = (typeof textFields)[number];

    const assignNullable = (field: TextField) => {
      const value = user[field];
      if (value === undefined) return;
      const normalized = value ?? null;
      values[field] = normalized;
      updateSet[field] = normalized;
    };

    textFields.forEach(assignNullable);

    if (user.lastSignedIn !== undefined) {
      values.lastSignedIn = user.lastSignedIn;
      updateSet.lastSignedIn = user.lastSignedIn;
    }
    if (user.role !== undefined) {
      values.role = user.role;
      updateSet.role = user.role;
    } else if (user.openId === ENV.ownerOpenId) {
      values.role = "admin";
      updateSet.role = "admin";
    }

    if (!values.lastSignedIn) {
      values.lastSignedIn = new Date();
    }

    if (Object.keys(updateSet).length === 0) {
      updateSet.lastSignedIn = new Date();
    }

    await db
      .insert(users)
      .values(values)
      .onDuplicateKeyUpdate({ set: updateSet });
  } catch (error) {
    console.error("[Database] Failed to upsert user:", error);
    throw error;
  }
}

export async function getUserByOpenId(openId: string) {
  const db = await getDb();
  if (!db) return undefined;
  let result;
  try {
    result = await db
      .select()
      .from(users)
      .where(eq(users.openId, openId))
      .limit(1);
  } catch (error) {
    if (!isMissingProfileBioColumnError(error)) throw error;
    result = await db
      .select(coreUserSelect)
      .from(users)
      .where(eq(users.openId, openId))
      .limit(1);
  }
  return result.length > 0 ? result[0] : undefined;
}

export async function getUserById(userId: number) {
  const db = await getDb();
  if (!db) return undefined;
  let result;
  try {
    result = await db.select().from(users).where(eq(users.id, userId)).limit(1);
  } catch (error) {
    if (!isMissingProfileBioColumnError(error)) throw error;
    result = await db
      .select(coreUserSelect)
      .from(users)
      .where(eq(users.id, userId))
      .limit(1);
  }
  return result.length > 0 ? result[0] : undefined;
}

export async function getAllUsers() {
  const db = await getDb();
  if (!db) return [];
  try {
    return await db.select().from(users).orderBy(desc(users.createdAt));
  } catch (error) {
    if (!isMissingProfileBioColumnError(error)) throw error;
    return db.select(coreUserSelect).from(users).orderBy(desc(users.createdAt));
  }
}

export function getMentionHandle(user: {
  id: number;
  name: string | null;
  email?: string | null;
}) {
  const base =
    user.name?.trim() || user.email?.split("@")[0] || `user-${user.id}`;
  const handle = base
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");

  return handle || `user-${user.id}`;
}

export async function searchMentionableUsers(query: string, limit = 8) {
  const db = await getDb();
  if (!db) return [];

  const trimmedQuery = query.trim().toLowerCase();
  const allUsers = await db
    .select({
      id: users.id,
      name: users.name,
      avatarUrl: users.avatarUrl,
      role: users.role,
      email: users.email,
    })
    .from(users)
    .orderBy(desc(users.createdAt))
    .limit(100);

  return allUsers
    .map(user => ({
      id: user.id,
      name: user.name || "Anonymous",
      avatarUrl: user.avatarUrl,
      role: user.role,
      handle: getMentionHandle(user),
    }))
    .filter(user => {
      if (!trimmedQuery) return true;
      return (
        user.handle.includes(trimmedQuery) ||
        user.name.toLowerCase().includes(trimmedQuery)
      );
    })
    .slice(0, limit);
}

export async function findUsersByMentionHandles(handles: string[]) {
  const db = await getDb();
  if (!db || handles.length === 0) return [];

  const normalizedHandles = new Set(
    handles.map(handle => handle.toLowerCase())
  );
  const allUsers = await db
    .select({
      id: users.id,
      name: users.name,
      email: users.email,
      avatarUrl: users.avatarUrl,
      role: users.role,
    })
    .from(users);

  return allUsers
    .map(user => ({
      id: user.id,
      name: user.name || "Anonymous",
      avatarUrl: user.avatarUrl,
      role: user.role,
      handle: getMentionHandle(user),
    }))
    .filter(user => normalizedHandles.has(user.handle));
}

export async function updateUserRole(
  userId: number,
  role: "user" | "admin" | "moderator"
) {
  const db = await getDb();
  if (!db) return;
  await db.update(users).set({ role }).where(eq(users.id, userId));
}

export async function updateUserAvatar(userId: number, avatarUrl: string) {
  const db = await getDb();
  if (!db) return;
  await db.update(users).set({ avatarUrl }).where(eq(users.id, userId));
}

export async function updateUserDisplayName(
  userId: number,
  displayName: string
) {
  const db = await getDb();
  if (!db) return;
  await db.update(users).set({ name: displayName }).where(eq(users.id, userId));
}

export async function updateUserProfileBio(userId: number, profileBio: string) {
  const db = await getDb();
  if (!db) return;
  await db.update(users).set({ profileBio }).where(eq(users.id, userId));
}

export async function getPublicUserProfile(userId: number) {
  const db = await getDb();
  if (!db) return undefined;

  const selectPublicProfile = (
    profileBio: typeof users.profileBio | ReturnType<typeof sql<string | null>>
  ) =>
    db
      .select({
        id: users.id,
        name: users.name,
        role: users.role,
        avatarUrl: users.avatarUrl,
        profileBio,
        createdAt: users.createdAt,
        articleCount: sql<number>`(SELECT COUNT(*) FROM articles WHERE articles.authorId = ${users.id} AND articles.isPublished = true)`,
      })
      .from(users)
      .where(eq(users.id, userId))
      .limit(1);

  let result;
  try {
    result = await selectPublicProfile(users.profileBio);
  } catch (error) {
    if (!isMissingProfileBioColumnError(error)) throw error;
    result = await selectPublicProfile(sql<string | null>`NULL`);
  }

  return result[0];
}

function normalizeEmail(email: string) {
  return email.trim().toLowerCase();
}

function normalizeAdminUsername(username: string) {
  return username.trim().toLowerCase();
}

// Existing installations include legacy user rows without local credentials.
// Never pick a single arbitrary row when a mailbox maps to multiple accounts.
export async function getRecoverableUserByEmail(email: string) {
  const database = await getDb();
  if (!database) throw new Error("Database not available");
  const normalizedEmail = normalizeEmail(email);
  const matches = await database.select(coreUserSelect).from(users)
    .where(sql`LOWER(TRIM(${users.email})) = ${normalizedEmail}`)
    .limit(2);
  if (matches.length !== 1 || normalizeEmail(matches[0].email || "") !== normalizedEmail) return null;
  const user = matches[0];
  const credentials = await database.select().from(userCredentials)
    .where(or(eq(userCredentials.userId, user.id), eq(userCredentials.email, normalizedEmail)));
  if (credentials.some(c => c.userId !== user.id || normalizeEmail(c.email) !== normalizedEmail)) return null;
  return user;
}

// Registration can reserve an entirely new identity, but MUST NOT ever return
// an existing user or attach a credential. The mailbox owner sets the password
// through an emailed, single-use token. Deterministic, length-safe openIds also
// protect simultaneous signups (the database has a unique openId constraint).
export async function reserveNewAccount(input: { name: string; email: string }) {
  const database = await getDb();
  if (!database) throw new Error("Database not available");
  const email = normalizeEmail(input.email);
  const openId = `email:${createHash("sha256").update(email).digest("hex").slice(0, 58)}`;
  try {
    return await database.transaction(async tx => {
      const existing = await tx.select({ id: users.id }).from(users)
        .where(sql`LOWER(TRIM(${users.email})) = ${email}`).limit(1).for("update");
      if (existing.length) return null;
      const credentials = await tx.select({ id: userCredentials.id }).from(userCredentials)
        .where(eq(userCredentials.email, email)).limit(1).for("update");
      if (credentials.length) return null;
      await tx.insert(users).values({
        openId, email, name: input.name, loginMethod: "email-pending", role: "user",
      });
      const [created] = await tx.select(coreUserSelect).from(users).where(eq(users.openId, openId)).limit(1);
      if (!created) throw new Error("Account creation failed");
      return created;
    });
  } catch (error) {
    // A competing registration may have won the unique-key race.
    let cause: unknown = error;
    while (cause && typeof cause === "object") {
      if ((cause as { code?: string }).code === "ER_DUP_ENTRY") return null;
      cause = (cause as { cause?: unknown }).cause;
    }
    throw error;
  }
}

export async function updateUserLastSignedIn(userId: number) {
  const database = await getDb();
  if (!database) return;

  await database
    .update(users)
    .set({ lastSignedIn: new Date() })
    .where(eq(users.id, userId));
}

export async function getUserCredentialByEmail(email: string) {
  const database = await getDb();
  if (!database) return null;

  const normalizedEmail = normalizeEmail(email);

  const result = await database
    .select()
    .from(userCredentials)
    .where(eq(userCredentials.email, normalizedEmail))
    .limit(1);

  const credential = result[0];
  return credential && normalizeEmail(credential.email) === normalizedEmail ? credential : null;
}

export async function getUserCredentialByUserId(userId: number) {
  const database = await getDb();
  if (!database) return null;
  const [credential] = await database.select().from(userCredentials)
    .where(eq(userCredentials.userId,userId)).limit(1);
  return credential ?? null;
}

export async function getLoginRateLimit(email: string) {
  const database = await getDb();
  if (!database) return null;

  const result = await database
    .select()
    .from(loginRateLimits)
    .where(eq(loginRateLimits.email, normalizeEmail(email)))
    .limit(1);

  return result[0] ?? null;
}

export async function recordFailedLoginAttempt(email: string, maxAttempts: number, lockoutMs: number) {
  const database = await getDb();
  if (!database) throw new Error("Database not available");
  const normalizedEmail = normalizeEmail(email);
  return database.transaction(async tx => {
    const now = new Date();
    await tx.insert(loginRateLimits).values({ email: normalizedEmail, failedAttemptCount: 0 })
      .onDuplicateKeyUpdate({ set: { email: sql`${loginRateLimits.email}` } });
    const [existing] = await tx.select().from(loginRateLimits)
      .where(eq(loginRateLimits.email, normalizedEmail)).limit(1).for("update");
    if (!existing) throw new Error("Login rate limit unavailable");
    if (existing.lockedUntil && existing.lockedUntil.getTime() > now.getTime()) return existing;
    const nextFailedAttemptCount = (existing.lockedUntil ? 0 : existing.failedAttemptCount) + 1;
    const lockedUntil = nextFailedAttemptCount >= maxAttempts ? new Date(now.getTime() + lockoutMs) : null;
    await tx.update(loginRateLimits).set({ failedAttemptCount: nextFailedAttemptCount, lockedUntil, lastFailedAt: now })
      .where(eq(loginRateLimits.email, normalizedEmail));
    return { ...existing, failedAttemptCount: nextFailedAttemptCount, lockedUntil, lastFailedAt: now, updatedAt: now };
  });
}

export async function clearLoginFailures(email: string) {
  const database = await getDb();
  if (!database) return;

  await database
    .update(loginRateLimits)
    .set({ failedAttemptCount: 0, lockedUntil: null, lastFailedAt: null })
    .where(eq(loginRateLimits.email, normalizeEmail(email)));
}

export async function getAdminLoginRateLimit(username: string) {
  const database = await getDb();
  if (!database) return null;

  let result;
  try {
    result = await database
      .select()
      .from(adminLoginRateLimits)
      .where(
        eq(adminLoginRateLimits.username, normalizeAdminUsername(username))
      )
      .limit(1);
  } catch (error) {
    if (!isMissingAdminSecurityTableError(error)) throw error;
    return null;
  }

  return result[0] ?? null;
}

export async function recordFailedAdminLoginAttempt(
  username: string,
  maxAttempts: number,
  lockoutMs: number
) {
  const database = await getDb();
  if (!database) return null;

  const normalizedUsername = normalizeAdminUsername(username);
  const existing = await getAdminLoginRateLimit(normalizedUsername);
  const now = new Date();
  const existingLock = existing?.lockedUntil;

  if (existingLock && existingLock.getTime() > now.getTime()) {
    return existing;
  }

  const nextFailedAttemptCount = (existing?.failedAttemptCount ?? 0) + 1;
  const lockedUntil =
    nextFailedAttemptCount >= maxAttempts
      ? new Date(now.getTime() + lockoutMs)
      : null;

  try {
    if (existing) {
      await database
        .update(adminLoginRateLimits)
        .set({
          failedAttemptCount: nextFailedAttemptCount,
          lockedUntil,
          lastFailedAt: now,
        })
        .where(eq(adminLoginRateLimits.username, normalizedUsername));
    } else {
      await database.insert(adminLoginRateLimits).values({
        username: normalizedUsername,
        failedAttemptCount: nextFailedAttemptCount,
        lockedUntil,
        lastFailedAt: now,
      });
    }
  } catch (error) {
    if (!isMissingAdminSecurityTableError(error)) throw error;
    return null;
  }

  return {
    id: existing?.id ?? 0,
    username: normalizedUsername,
    failedAttemptCount: nextFailedAttemptCount,
    lockedUntil,
    lastFailedAt: now,
    updatedAt: now,
  };
}

export async function clearAdminLoginFailures(username: string) {
  const database = await getDb();
  if (!database) return;

  try {
    await database
      .update(adminLoginRateLimits)
      .set({ failedAttemptCount: 0, lockedUntil: null, lastFailedAt: null })
      .where(
        eq(adminLoginRateLimits.username, normalizeAdminUsername(username))
      );
  } catch (error) {
    if (!isMissingAdminSecurityTableError(error)) throw error;
  }
}

export async function shouldAllowPasswordResetRequest(
  email: string, maxRequests: number, windowMs: number
) {
  const database = await getDb();
  if (!database) throw new Error("Database not available");
  const normalizedEmail = normalizeEmail(email);
  return database.transaction(async tx => {
    const now = new Date();
    // Establish the row, then lock it before checking/updating the quota.
    await tx.insert(passwordResetRateLimits).values({
      email: normalizedEmail, requestCount: 0, windowStartedAt: now,
    }).onDuplicateKeyUpdate({ set: { email: sql`${passwordResetRateLimits.email}` } });
    const [row] = await tx.select().from(passwordResetRateLimits)
      .where(eq(passwordResetRateLimits.email, normalizedEmail)).limit(1).for("update");
    if (!row) throw new Error("Recovery rate limit unavailable");
    const inWindow = now.getTime() - row.windowStartedAt.getTime() < windowMs;
    if (inWindow && row.requestCount >= maxRequests) return false;
    await tx.update(passwordResetRateLimits).set({
      requestCount: inWindow ? row.requestCount + 1 : 1,
      windowStartedAt: inWindow ? row.windowStartedAt : now,
      lastRequestedAt: now,
    }).where(eq(passwordResetRateLimits.email, normalizedEmail));
    return true;
  });
}

export async function createPasswordResetToken(input: {
  userId: number;
  email: string;
  tokenHash: string;
  expiresAt: Date;
}) {
  const database = await getDb();
  if (!database) {
    throw new Error("Database not available");
  }

  await database.insert(passwordResetTokens).values({
    userId: input.userId,
    email: normalizeEmail(input.email),
    tokenHash: input.tokenHash,
    expiresAt: input.expiresAt,
  });
}

export async function invalidatePasswordResetToken(tokenHash: string) {
  const database = await getDb();
  if (!database) throw new Error("Database not available");
  await database.update(passwordResetTokens).set({ usedAt: new Date() })
    .where(and(eq(passwordResetTokens.tokenHash, tokenHash), isNull(passwordResetTokens.usedAt)));
}

// A verified recovery token is the ONLY route to establishing or replacing
// a local password. Lock the account first so concurrent token confirmations
// serialize, validate the binding again, consume all its old links, and update
// the credential atomically. A mail-address collision fails closed.
export async function completeVerifiedPasswordReset(tokenHash: string, makePasswordHash: () => string) {
  const database = await getDb();
  if (!database) throw new Error("Database not available");
  const [candidate] = await database.select({ userId: passwordResetTokens.userId, email: passwordResetTokens.email })
    .from(passwordResetTokens).where(eq(passwordResetTokens.tokenHash, tokenHash)).limit(1);
  if (!candidate) return false;
  return database.transaction(async tx => {
    const email = normalizeEmail(candidate.email);
    const matches = await tx.select(coreUserSelect).from(users)
      .where(sql`LOWER(TRIM(${users.email})) = ${email}`).limit(2).for("update");
    if (matches.length !== 1) return false;
    const [user] = matches;
    if (user.id !== candidate.userId || !user.email || normalizeEmail(user.email) !== email) return false;
    const [token] = await tx.select().from(passwordResetTokens)
      .where(eq(passwordResetTokens.tokenHash, tokenHash)).limit(1).for("update");
    const now = new Date();
    if (!token || token.userId !== user.id || token.usedAt ||
      token.expiresAt.getTime() <= now.getTime() || normalizeEmail(token.email) !== email) return false;

    const credentials = await tx.select().from(userCredentials)
      .where(or(eq(userCredentials.userId, user.id), eq(userCredentials.email, email))).for("update");
    if (credentials.some(c => c.userId !== user.id || normalizeEmail(c.email) !== email)) return false;
    const passwordHash = makePasswordHash();
    if (credentials.length) {
      await tx.update(userCredentials).set({ passwordHash }).where(eq(userCredentials.userId, user.id));
    } else {
      await tx.insert(userCredentials).values({ userId: user.id, email, passwordHash });
    }
    if (user.loginMethod === "email-pending") {
      await tx.update(users).set({ loginMethod: "email" }).where(eq(users.id, user.id));
    }
    await tx.update(passwordResetTokens).set({ usedAt: now })
      .where(and(eq(passwordResetTokens.userId, user.id), isNull(passwordResetTokens.usedAt)));
    await tx.update(loginRateLimits).set({ failedAttemptCount: 0, lockedUntil: null, lastFailedAt: null })
      .where(eq(loginRateLimits.email, email));
    return true;
  });
}

// ─── Admin Credentials ──────────────────────────────────────────────────────

export async function getAdminCredentialByUsername(username: string) {
  const db = await getDb();
  if (!db) return undefined;
  const normalizedUsername = normalizeAdminUsername(username);
  const result = await db
    .select()
    .from(adminCredentials)
    .where(
      or(
        eq(adminCredentials.username, username),
        eq(adminCredentials.username, normalizedUsername)
      )
    )
    .limit(1);
  return result.length > 0 ? result[0] : undefined;
}

export async function upgradeAdminPassword(id: number, oldHash: string, passwordHash: string) {
  const database = await getDb();
  if (!database) throw new Error("Database unavailable");
  await database.update(adminCredentials).set({ passwordHash })
    .where(and(eq(adminCredentials.id, id), eq(adminCredentials.passwordHash, oldHash)));
}

export async function createInitialAdminCredential(username: string, passwordHash: string) {
  const database = await getDb();
  if (!database) throw new Error("Database unavailable");
  return database.transaction(async tx => {
    const rows = await tx.select({ id: adminCredentials.id }).from(adminCredentials).for("update");
    if (rows.length) return false;
    await tx.insert(adminCredentials).values({ username: normalizeAdminUsername(username), passwordHash });
    return true;
  });
}

export async function adminCredentialExists() {
  const db = await getDb();
  if (!db) return false;
  const result = await db
    .select({ id: adminCredentials.id })
    .from(adminCredentials)
    .limit(1);
  return result.length > 0;
}

export async function createAdminActionLog(input: {
  actorType: string;
  actorUsername?: string | null;
  actorUserId?: number | null;
  actorRole?: string | null;
  action: string;
  targetType?: string | null;
  targetId?: string | number | null;
  metadata?: Record<string, unknown> | null;
  ipAddress?: string | null;
  userAgent?: string | null;
}) {
  const db = await getDb();
  if (!db) return;

  try {
    await db.insert(adminActionLogs).values({
      actorType: input.actorType,
      actorUsername: input.actorUsername ?? null,
      actorUserId: input.actorUserId ?? null,
      actorRole: input.actorRole ?? null,
      action: input.action,
      targetType: input.targetType ?? null,
      targetId:
        input.targetId === undefined || input.targetId === null
          ? null
          : String(input.targetId),
      metadata: input.metadata ? JSON.stringify(input.metadata) : null,
      ipAddress: input.ipAddress ?? null,
      userAgent: input.userAgent?.slice(0, 512) ?? null,
    });
  } catch (error) {
    if (!isMissingAdminSecurityTableError(error)) throw error;
  }
}

export async function getAdminActionLogs(limit = 100) {
  const db = await getDb();
  if (!db) return [];

  try {
    return await db
      .select()
      .from(adminActionLogs)
      .orderBy(desc(adminActionLogs.createdAt), desc(adminActionLogs.id))
      .limit(limit);
  } catch (error) {
    if (!isMissingAdminSecurityTableError(error)) throw error;
    return [];
  }
}

// ─── Codex Publisher Automation ────────────────────────────────────────────

export async function createCodexPublisherToken(input: {
  id: string;
  name: string;
  tokenHash: string;
  scopes: string[];
  expiresAt?: Date | null;
}) {
  const db = await getDb();
  if (!db) throw new Error("Database not available");

  await db.insert(codexPublisherTokens).values({
    id: input.id,
    name: input.name,
    tokenHash: input.tokenHash,
    scopes: input.scopes,
    expiresAt: input.expiresAt ?? null,
    active: true,
  });
}

export async function getCodexPublisherTokenByHash(tokenHash: string) {
  const db = await getDb();
  if (!db) return null;

  const result = await db
    .select()
    .from(codexPublisherTokens)
    .where(eq(codexPublisherTokens.tokenHash, tokenHash))
    .limit(1);

  return result[0] ?? null;
}

export async function listCodexPublisherTokens() {
  const db = await getDb();
  if (!db) return [];

  return db
    .select({
      id: codexPublisherTokens.id,
      name: codexPublisherTokens.name,
      scopes: codexPublisherTokens.scopes,
      createdAt: codexPublisherTokens.createdAt,
      expiresAt: codexPublisherTokens.expiresAt,
      lastUsedAt: codexPublisherTokens.lastUsedAt,
      active: codexPublisherTokens.active,
    })
    .from(codexPublisherTokens)
    .orderBy(desc(codexPublisherTokens.createdAt));
}

export async function updateCodexPublisherTokenLastUsed(tokenId: string) {
  const db = await getDb();
  if (!db) return;

  await db
    .update(codexPublisherTokens)
    .set({ lastUsedAt: new Date() })
    .where(eq(codexPublisherTokens.id, tokenId));
}

export async function revokeCodexPublisherToken(tokenId: string) {
  const db = await getDb();
  if (!db) return;

  await db
    .update(codexPublisherTokens)
    .set({ active: false })
    .where(eq(codexPublisherTokens.id, tokenId));
}

export async function revokeAllCodexPublisherTokens() {
  const db = await getDb();
  if (!db) return;

  await db.update(codexPublisherTokens).set({ active: false });
}

export async function createCodexPublisherLog(input: {
  tokenId?: string | null;
  action: string;
  articleId?: number | null;
  ipAddress?: string | null;
  success: boolean;
  errorMessage?: string | null;
}) {
  const db = await getDb();
  if (!db) return;

  await db.insert(codexPublisherLogs).values({
    tokenId: input.tokenId ?? null,
    action: input.action,
    articleId: input.articleId ?? null,
    ipAddress: input.ipAddress ?? null,
    success: input.success,
    errorMessage: input.errorMessage ?? null,
  });
}

export async function getCodexPublisherLogs(limit = 100) {
  const db = await getDb();
  if (!db) return [];

  return db
    .select({
      id: codexPublisherLogs.id,
      tokenId: codexPublisherLogs.tokenId,
      tokenName: codexPublisherTokens.name,
      action: codexPublisherLogs.action,
      articleId: codexPublisherLogs.articleId,
      timestamp: codexPublisherLogs.timestamp,
      ipAddress: codexPublisherLogs.ipAddress,
      success: codexPublisherLogs.success,
      errorMessage: codexPublisherLogs.errorMessage,
    })
    .from(codexPublisherLogs)
    .leftJoin(
      codexPublisherTokens,
      eq(codexPublisherLogs.tokenId, codexPublisherTokens.id)
    )
    .orderBy(desc(codexPublisherLogs.timestamp), desc(codexPublisherLogs.id))
    .limit(limit);
}

export async function countCodexPublisherActionsSince(
  tokenId: string,
  action: string,
  since: Date
) {
  const db = await getDb();
  if (!db) return 0;

  const result = await db
    .select({ count: sql<number>`COUNT(*)` })
    .from(codexPublisherLogs)
    .where(
      and(
        eq(codexPublisherLogs.tokenId, tokenId),
        eq(codexPublisherLogs.action, action),
        eq(codexPublisherLogs.success, true),
        sql`${codexPublisherLogs.timestamp} >= ${since}`
      )
    );

  return Number(result[0]?.count ?? 0);
}

export async function getLatestSuccessfulCodexPublisherAction(action: string) {
  const db = await getDb();
  if (!db) return null;

  const result = await db
    .select()
    .from(codexPublisherLogs)
    .where(
      and(
        eq(codexPublisherLogs.action, action),
        eq(codexPublisherLogs.success, true)
      )
    )
    .orderBy(desc(codexPublisherLogs.timestamp), desc(codexPublisherLogs.id))
    .limit(1);

  return result[0] ?? null;
}

// ─── Articles ──────────────────────────────────────────────────────────────

export async function getArticles(
  limit = 50,
  offset = 0,
  searchQuery?: string,
  sortBy: "newest" | "oldest" | "mostViewed" = "newest"
) {
  const db = await getDb();
  if (!db) return [];

  // Build where conditions
  const whereConditions = [eq(articles.isPublished, true)];
  if (searchQuery && searchQuery.trim()) {
    const searchTerm = `%${searchQuery.trim()}%`;
    const searchCondition = or(
      like(articles.title, searchTerm),
      like(articles.content, searchTerm),
      like(articles.excerpt, searchTerm)
    );
    if (searchCondition) whereConditions.push(searchCondition);
  }

  const whereClause = and(...whereConditions);

  // Determine sort order
  let orderByClause;
  if (sortBy === "oldest") {
    orderByClause = [desc(articles.isPinned), asc(articles.createdAt)];
  } else if (sortBy === "mostViewed") {
    orderByClause = [
      desc(articles.isPinned),
      desc(articles.viewCount),
      desc(articles.createdAt),
    ];
  } else {
    // Default: newest
    orderByClause = [desc(articles.isPinned), desc(articles.createdAt)];
  }

  return db
    .select({
      id: articles.id,
      title: articles.title,
      excerpt: articles.excerpt,
      coverImageUrl: articles.coverImageUrl,
      authorId: articles.authorId,
      authorName: users.name,
      authorRole: users.role,
      authorAvatar: users.avatarUrl,
      isPinned: articles.isPinned,
      isLocked: articles.isLocked,
      viewCount: articles.viewCount,
      createdAt: articles.createdAt,
      updatedAt: articles.updatedAt,
      commentCount: sql<number>`(SELECT COUNT(*) FROM comments WHERE comments.articleId = articles.id)`,
    })
    .from(articles)
    .leftJoin(users, eq(articles.authorId, users.id))
    .where(whereClause)
    .orderBy(...orderByClause)
    .limit(limit)
    .offset(offset);
}

export async function getArticleById(articleId: number) {
  const db = await getDb();
  if (!db) return undefined;
  const result = await db
    .select({
      id: articles.id,
      title: articles.title,
      content: articles.content,
      excerpt: articles.excerpt,
      coverImageUrl: articles.coverImageUrl,
      authorId: articles.authorId,
      authorName: users.name,
      authorRole: users.role,
      authorAvatar: users.avatarUrl,
      isPinned: articles.isPinned,
      isLocked: articles.isLocked,
      isPublished: articles.isPublished,
      viewCount: articles.viewCount,
      createdAt: articles.createdAt,
      updatedAt: articles.updatedAt,
      editedAt: articles.editedAt,
    })
    .from(articles)
    .leftJoin(users, eq(articles.authorId, users.id))
    .where(eq(articles.id, articleId))
    .limit(1);
  return result.length > 0 ? result[0] : undefined;
}

export async function createArticle(
  title: string,
  content: string,
  excerpt: string | null,
  coverImageUrl: string | null,
  authorId: number
) {
  const db = await getDb();
  if (!db) return undefined;
  const result = await db
    .insert(articles)
    .values({ title, content, excerpt, coverImageUrl, authorId });
  return result[0].insertId;
}

export async function updateArticle(
  articleId: number,
  title: string,
  content: string,
  excerpt: string | null,
  coverImageUrl: string | null
) {
  const db = await getDb();
  if (!db) return;
  await db
    .update(articles)
    .set({ title, content, excerpt, coverImageUrl, editedAt: new Date() })
    .where(eq(articles.id, articleId));
}

export async function deleteArticle(articleId: number) {
  const db = await getDb();
  if (!db) return;
  await db.delete(notifications).where(eq(notifications.articleId, articleId));
  await db.delete(comments).where(eq(comments.articleId, articleId));
  await db.delete(articles).where(eq(articles.id, articleId));
}

export async function countArticlesByAuthor(authorId: number): Promise<number> {
  const db = await getDb();
  if (!db) return 0;

  const result = await db
    .select({ count: sql<number>`COUNT(*)` })
    .from(articles)
    .where(eq(articles.authorId, authorId));

  return Number(result[0]?.count ?? 0);
}

export async function deleteArticlesByAuthor(
  authorId: number
): Promise<number> {
  const db = await getDb();
  if (!db) return 0;

  const userArticles = await db
    .select({ id: articles.id })
    .from(articles)
    .where(eq(articles.authorId, authorId));

  const articleIds = userArticles.map(article => article.id);

  if (articleIds.length === 0) {
    return 0;
  }

  await db
    .delete(notifications)
    .where(inArray(notifications.articleId, articleIds));
  await db.delete(comments).where(inArray(comments.articleId, articleIds));
  await db.delete(articles).where(inArray(articles.id, articleIds));

  return articleIds.length;
}

export async function togglePinArticle(articleId: number, isPinned: boolean) {
  const db = await getDb();
  if (!db) return;
  await db.update(articles).set({ isPinned }).where(eq(articles.id, articleId));
}

export async function toggleLockArticle(articleId: number, isLocked: boolean) {
  const db = await getDb();
  if (!db) return;
  await db.update(articles).set({ isLocked }).where(eq(articles.id, articleId));
}

export async function incrementArticleViewCount(articleId: number) {
  const db = await getDb();
  if (!db) return;
  await db
    .update(articles)
    .set({ viewCount: sql`${articles.viewCount} + 1` })
    .where(eq(articles.id, articleId));
}

function parseNewsTags(value: string | null | undefined): string[] {
  if (!value) return [];
  try {
    const parsed = JSON.parse(value);
    if (Array.isArray(parsed)) {
      return parsed.filter(
        (tag): tag is string => typeof tag === "string" && tag.trim().length > 0
      );
    }
  } catch {
    // Older rows may have comma-separated tags.
  }
  return value
    .split(",")
    .map(tag => tag.trim())
    .filter(Boolean);
}

function serializeNewsTags(tags: string[] | null | undefined): string | null {
  const normalized = Array.from(
    new Set(
      (tags ?? [])
        .map(tag => tag.trim())
        .filter(Boolean)
        .map(tag => tag.slice(0, 48))
    )
  ).slice(0, 12);

  return normalized.length > 0 ? JSON.stringify(normalized) : null;
}

function hydrateNewsArticle<
  T extends {
    tags?: string | null;
    isPublished?: boolean;
    status?: "draft" | "published";
  },
>(article: T) {
  return {
    ...article,
    tags: parseNewsTags(article.tags),
    status: article.status ?? (article.isPublished ? "published" : "draft"),
  };
}

// A missing new table must not take public news articles offline during deployment.
function isMissingNewsCommentsTable(error: unknown): boolean {
  let current: unknown = error;
  while (current && typeof current === "object") {
    const item = current as { code?: string; message?: string; sqlMessage?: string; cause?: unknown };
    if (item.code === "ER_NO_SUCH_TABLE" && /news_comments/i.test(`${item.message ?? ""} ${item.sqlMessage ?? ""}`)) return true;
    current = item.cause;
  }
  return false;
}

async function attachNewsCommentCounts<T extends { id: number }>(rows: T[]) {
  if (!rows.length) return [];
  const db = await getDb();
  if (!db) return rows.map(row => ({ ...row, commentCount: null }));
  try {
    const counts = await db.select({
      articleId: newsComments.articleId,
      count: sql<number>`COUNT(*)`.mapWith(Number),
    }).from(newsComments)
      .where(inArray(newsComments.articleId, rows.map(row => row.id)))
      .groupBy(newsComments.articleId);
    const byArticle = new Map(counts.map(row => [row.articleId, row.count]));
    return rows.map(row => ({ ...row, commentCount: byArticle.get(row.id) ?? 0 }));
  } catch (error) {
    if (!isMissingNewsCommentsTable(error)) throw error;
    return rows.map(row => ({ ...row, commentCount: null }));
  }
}

export async function getNewsArticles(
  input: {
    limit?: number;
    offset?: number;
    searchQuery?: string;
    category?: string;
    includeUnpublished?: boolean;
  } = {}
) {
  const db = await getDb();
  if (!db) return [];

  const whereConditions = [];
  if (!input.includeUnpublished) {
    const publishedCondition = and(
      eq(newsArticles.isPublished, true),
      eq(newsArticles.status, "published")
    );
    if (publishedCondition) whereConditions.push(publishedCondition);
  }
  if (input.category?.trim()) {
    whereConditions.push(eq(newsArticles.category, input.category.trim()));
  }
  if (input.searchQuery?.trim()) {
    const searchTerm = `%${input.searchQuery.trim()}%`;
    const searchCondition = or(
      like(newsArticles.title, searchTerm),
      like(newsArticles.subtitle, searchTerm),
      like(newsArticles.content, searchTerm),
      like(newsArticles.excerpt, searchTerm),
      like(newsArticles.attributions, searchTerm),
      like(newsArticles.authorName, searchTerm),
      like(newsArticles.tags, searchTerm)
    );
    if (searchCondition) whereConditions.push(searchCondition);
  }

  const whereClause =
    whereConditions.length > 0 ? and(...whereConditions) : undefined;

  const query = db
    .select({
      id: newsArticles.id,
      title: newsArticles.title,
      subtitle: newsArticles.subtitle,
      content: newsArticles.content,
      excerpt: newsArticles.excerpt,
      coverImageUrl: newsArticles.coverImageUrl,
      attributions: newsArticles.attributions,
      category: newsArticles.category,
      tags: newsArticles.tags,
      status: newsArticles.status,
      authorId: newsArticles.authorId,
      authorName: newsArticles.authorName,
      authorXUrl: newsArticles.authorXUrl,
      isFeatured: newsArticles.isFeatured,
      isPublished: newsArticles.isPublished,
      viewCount: newsArticles.viewCount,
      createdAt: newsArticles.createdAt,
      updatedAt: newsArticles.updatedAt,
      editedAt: newsArticles.editedAt,
      publishedAt: newsArticles.publishedAt,
    })
    .from(newsArticles)
    .$dynamic();

  if (whereClause) query.where(whereClause);

  const result = await query
    .orderBy(desc(newsArticles.isFeatured), desc(sql`COALESCE(${newsArticles.publishedAt}, ${newsArticles.createdAt})`), desc(newsArticles.id))
    .limit(input.limit ?? 50)
    .offset(input.offset ?? 0);

  return attachNewsCommentCounts(result.map(hydrateNewsArticle));
}

// Sitemap queries do not select full article bodies. The special news feed
// is sorted by original publication time, not by pin/feature status or edits.
export async function getNewsSitemapEntries(window?: { since: Date; until: Date }) {
  const db = await getDb();
  if (!db) return [];
  const conditions = [eq(newsArticles.status, "published"), eq(newsArticles.isPublished, true)];
  if (window) conditions.push(gte(newsArticles.publishedAt, window.since), lte(newsArticles.publishedAt, window.until));
  return db.select({
    id: newsArticles.id,
    title: newsArticles.title,
    createdAt: newsArticles.createdAt,
    publishedAt: newsArticles.publishedAt,
    editedAt: newsArticles.editedAt,
    isPublished: newsArticles.isPublished,
    status: newsArticles.status,
  }).from(newsArticles).where(and(...conditions))
    .orderBy(desc(sql`COALESCE(${newsArticles.publishedAt}, ${newsArticles.createdAt})`), desc(newsArticles.id))
    .limit(window ? 1000 : 49995);
}

export async function getFeaturedNewsArticle() {
  const db = await getDb();
  if (!db) return undefined;

  const result = await db
    .select()
    .from(newsArticles)
    .where(
      and(
        eq(newsArticles.isFeatured, true),
        eq(newsArticles.isPublished, true),
        eq(newsArticles.status, "published")
      )
    )
    .orderBy(desc(sql`COALESCE(${newsArticles.publishedAt}, ${newsArticles.createdAt})`))
    .limit(1);

  return result[0] ? (await attachNewsCommentCounts([hydrateNewsArticle(result[0])]))[0] : undefined;
}

// Breaking is an independent, single editorial slot stored in the existing
// site-settings table. No change to the news article schema is needed.
const NEWS_BREAKING_SETTING = "newsBreakingArticleId";
export async function getBreakingNewsArticleId() {
  const value = await getSetting(NEWS_BREAKING_SETTING);
  if (!value || !/^\d+$/.test(value)) return null;
  const id = Number(value);
  return Number.isSafeInteger(id) && id > 0 ? id : null;
}

export async function getBreakingNewsArticle() {
  const id = await getBreakingNewsArticleId();
  // Public lookup intentionally excludes drafts and deleted stories.
  return id === null ? undefined : getNewsArticleById(id);
}

export async function setBreakingNewsArticle(articleId: number | null) {
  const db = await getDb();
  if (!db) throw new Error("Database is unavailable");
  const value = articleId === null ? "" : String(articleId);
  await db.transaction(async tx => {
    // Serialize selection with article updates/deletions. A story that
    // became a draft after the router's check cannot be pinned.
    if (articleId !== null) {
      const [article] = await tx.select({ id: newsArticles.id }).from(newsArticles)
        .where(and(eq(newsArticles.id, articleId), eq(newsArticles.status, "published"), eq(newsArticles.isPublished, true)))
        .limit(1).for("update");
      if (!article) throw new Error("Only published news articles can be selected as breaking");
    }
    await tx.insert(siteSettings).values({ key: NEWS_BREAKING_SETTING, value })
      .onDuplicateKeyUpdate({ set: { value } });
  });
}

// Clear only the selection pointing at the article being removed; leave a
// newer admin selection in place if another article has already been pinned.
async function clearBreakingNewsArticleIfSelected(articleId: number) {
  const db = await getDb();
  if (!db) return;
  await db.update(siteSettings).set({ value: "" }).where(and(
    eq(siteSettings.key, NEWS_BREAKING_SETTING),
    eq(siteSettings.value, String(articleId)),
  ));
}

// Keep the editor's selector lightweight and include older published articles
// beyond the dashboard's current list page.
export async function getNewsFeatureOptions() {
  const db = await getDb();
  if (!db) return [];
  const rows = await db.select({
    id: newsArticles.id,
    title: newsArticles.title,
    isFeatured: newsArticles.isFeatured,
    publishedAt: newsArticles.publishedAt,
    createdAt: newsArticles.createdAt,
  }).from(newsArticles)
    .where(and(eq(newsArticles.status, "published"), eq(newsArticles.isPublished, true)))
    .orderBy(desc(newsArticles.isFeatured), desc(sql`COALESCE(${newsArticles.publishedAt}, ${newsArticles.createdAt})`), desc(newsArticles.id));
  const breakingId = await getBreakingNewsArticleId();
  return rows.map(article => ({ ...article, isBreaking: article.id === breakingId }));
}

export async function getNewsArticleById(
  articleId: number,
  includeUnpublished = false
) {
  const db = await getDb();
  if (!db) return undefined;

  const conditions = [eq(newsArticles.id, articleId)];
  if (!includeUnpublished) {
    const publishedCondition = and(
      eq(newsArticles.isPublished, true),
      eq(newsArticles.status, "published")
    );
    if (publishedCondition) conditions.push(publishedCondition);
  }

  const result = await db
    .select()
    .from(newsArticles)
    .where(and(...conditions))
    .limit(1);

  return result[0] ? (await attachNewsCommentCounts([hydrateNewsArticle(result[0])]))[0] : undefined;
}

export async function incrementNewsArticleView(articleId: number) {
  const db = await getDb();
  if (!db) throw new Error("Database is unavailable");
  // Atomic increment; a view must not alter the article's editorial timestamps.
  const [result] = await db.update(newsArticles).set({
    viewCount: sql`${newsArticles.viewCount} + 1`,
    updatedAt: sql`${newsArticles.updatedAt}`,
  }).where(and(eq(newsArticles.id, articleId), eq(newsArticles.isPublished, true), eq(newsArticles.status, "published")));
  return result.affectedRows > 0;
}

export async function getNewsComments(articleId: number, offset = 0, limit = 50) {
  const db = await getDb();
  if (!db) throw new Error("Database is unavailable");
  return db.select({
    id: newsComments.id,
    authorId: newsComments.authorId,
    authorName: users.name,
    authorRole: users.role,
    content: newsComments.content,
    createdAt: newsComments.createdAt,
  }).from(newsComments)
    .innerJoin(newsArticles, eq(newsComments.articleId, newsArticles.id))
    .leftJoin(users, eq(newsComments.authorId, users.id))
    .where(and(eq(newsComments.articleId, articleId), eq(newsArticles.isPublished, true), eq(newsArticles.status, "published")))
    .orderBy(desc(newsComments.createdAt), desc(newsComments.id))
    .limit(limit).offset(offset);
}

export async function createNewsComment(articleId: number, authorId: number, content: string) {
  const db = await getDb();
  if (!db) throw new Error("Database is unavailable");
  const [result] = await db.insert(newsComments).values({ articleId, authorId, content });
  return result.insertId;
}

export async function getNewsCommentById(id: number) {
  const db = await getDb();
  if (!db) throw new Error("Database is unavailable");
  const [comment] = await db.select().from(newsComments).where(eq(newsComments.id, id)).limit(1);
  return comment;
}

export async function deleteNewsComment(id: number) {
  const db = await getDb();
  if (!db) throw new Error("Database is unavailable");
  await db.delete(newsComments).where(eq(newsComments.id, id));
}

export async function createNewsArticle(input: {
  title: string;
  subtitle: string | null;
  content: string;
  excerpt: string | null;
  coverImageUrl: string | null;
  attributions: string | null;
  category: string;
  tags: string[];
  status: "draft" | "published";
  authorId: number | null;
  authorName: string;
  authorXUrl: string | null;
  isPublished: boolean;
}) {
  const db = await getDb();
  if (!db) return undefined;

  const result = await db.insert(newsArticles).values({
    ...input,
    tags: serializeNewsTags(input.tags),
    isPublished: input.status === "published" && input.isPublished,
    publishedAt: input.status === "published" && input.isPublished ? new Date() : null,
  });
  return result[0].insertId;
}

export async function updateNewsArticle(
  articleId: number,
  input: {
    title: string;
    subtitle: string | null;
    content: string;
    excerpt: string | null;
    coverImageUrl: string | null;
    attributions: string | null;
    category: string;
    tags: string[];
    status: "draft" | "published";
    authorName: string;
    authorXUrl: string | null;
    isPublished: boolean;
  }
) {
  const db = await getDb();
  if (!db) return;

  await db
    .update(newsArticles)
    .set({
      ...input,
      tags: serializeNewsTags(input.tags),
      isPublished: input.status === "published" && input.isPublished,
      ...(input.status !== "published" || !input.isPublished ? { isFeatured: false } : {}),
      publishedAt: input.status === "published" && input.isPublished
        ? sql`COALESCE(${newsArticles.publishedAt}, CURRENT_TIMESTAMP)`
        : sql`${newsArticles.publishedAt}`,
      editedAt: new Date(),
    })
    .where(eq(newsArticles.id, articleId));
  if (input.status !== "published" || !input.isPublished) await clearBreakingNewsArticleIfSelected(articleId);
}

export async function publishNewsArticle(articleId: number) {
  const db = await getDb();
  if (!db) return;
  await db
    .update(newsArticles)
    .set({ status: "published", isPublished: true, publishedAt: sql`COALESCE(${newsArticles.publishedAt}, CURRENT_TIMESTAMP)` })
    .where(eq(newsArticles.id, articleId));
}

export async function deleteNewsArticle(articleId: number) {
  const db = await getDb();
  if (!db) return;
  await db.delete(newsArticles).where(eq(newsArticles.id, articleId));
  await clearBreakingNewsArticleIfSelected(articleId);
}

export async function setFeaturedNewsArticle(articleId: number | null) {
  const db = await getDb();
  if (!db) throw new Error("Database is unavailable");

  if (articleId === null) {
    await db.update(newsArticles)
      .set({ isFeatured: false })
      .where(eq(newsArticles.isFeatured, true));
    return;
  }
  // Switch the pin in one statement instead of temporarily clearing every
  // row. The publication checks also protect against an unpublish in flight.
  await db
    .update(newsArticles)
    .set({
      isFeatured: sql`CASE WHEN ${newsArticles.id} = ${articleId}
        AND ${newsArticles.isPublished} = TRUE
        AND ${newsArticles.status} = 'published'
        THEN TRUE ELSE FALSE END`,
    })
    .where(or(eq(newsArticles.isFeatured, true), eq(newsArticles.id, articleId)));
}

export async function getArticlesByAuthor(authorId: number) {
  const db = await getDb();
  if (!db) return [];
  return db
    .select({
      id: articles.id,
      title: articles.title,
      excerpt: articles.excerpt,
      coverImageUrl: articles.coverImageUrl,
      isPinned: articles.isPinned,
      viewCount: articles.viewCount,
      createdAt: articles.createdAt,
      commentCount: sql<number>`(SELECT COUNT(*) FROM comments WHERE comments.articleId = articles.id)`,
    })
    .from(articles)
    .where(and(eq(articles.authorId, authorId), eq(articles.isPublished, true)))
    .orderBy(desc(articles.createdAt));
}

// ─── Comments ──────────────────────────────────────────────────────────────

export async function getCommentsByArticle(articleId: number) {
  const db = await getDb();
  if (!db) return [];
  return db
    .select({
      id: comments.id,
      content: comments.content,
      articleId: comments.articleId,
      authorId: comments.authorId,
      authorName: users.name,
      authorRole: users.role,
      authorAvatar: users.avatarUrl,
      createdAt: comments.createdAt,
      updatedAt: comments.updatedAt,
    })
    .from(comments)
    .leftJoin(users, eq(comments.authorId, users.id))
    .where(eq(comments.articleId, articleId))
    .orderBy(desc(comments.createdAt));
}

export async function createComment(
  content: string,
  articleId: number,
  authorId: number
) {
  const db = await getDb();
  if (!db) return undefined;
  const result = await db
    .insert(comments)
    .values({ content, articleId, authorId });
  return result[0].insertId;
}

export async function getCommentById(commentId: number) {
  const db = await getDb();
  if (!db) return undefined;

  const result = await db
    .select({
      id: comments.id,
      content: comments.content,
      articleId: comments.articleId,
      authorId: comments.authorId,
      createdAt: comments.createdAt,
      updatedAt: comments.updatedAt,
    })
    .from(comments)
    .where(eq(comments.id, commentId))
    .limit(1);

  return result.length > 0 ? result[0] : undefined;
}

export async function deleteComment(commentId: number) {
  const db = await getDb();
  if (!db) return;
  await db.delete(notifications).where(eq(notifications.commentId, commentId));
  await db.delete(comments).where(eq(comments.id, commentId));
}

export async function deleteCommentsByAuthor(
  authorId: number
): Promise<number> {
  const db = await getDb();
  if (!db) return 0;

  const userComments = await db
    .select({ id: comments.id })
    .from(comments)
    .where(eq(comments.authorId, authorId));

  const commentIds = userComments.map(comment => comment.id);

  if (commentIds.length) {
    await db.delete(notifications).where(inArray(notifications.commentId, commentIds));
    await db.delete(comments).where(inArray(comments.id, commentIds));
  }

  let deletedNewsComments = 0;
  try {
    const [result] = await db.delete(newsComments).where(eq(newsComments.authorId, authorId));
    deletedNewsComments = result.affectedRows;
  } catch (error) {
    if (!isMissingNewsCommentsTable(error)) throw error;
  }
  return commentIds.length + deletedNewsComments;
}

// ─── Notifications ────────────────────────────────────────────────────────

export async function createArticleCommentNotification(input: {
  userId: number;
  actorId: number;
  articleId: number;
  commentId: number;
  type?: "article_comment" | "comment_mention";
}) {
  const db = await getDb();
  if (!db) return;
  await db.insert(notifications).values({
    userId: input.userId,
    actorId: input.actorId,
    type: input.type ?? "article_comment",
    articleId: input.articleId,
    commentId: input.commentId,
  });
}

export async function getNotificationsForUser(userId: number, limit = 20) {
  const db = await getDb();
  if (!db) return [];

  return db
    .select({
      id: notifications.id,
      type: notifications.type,
      articleId: notifications.articleId,
      commentId: notifications.commentId,
      isRead: notifications.isRead,
      createdAt: notifications.createdAt,
      actorId: notifications.actorId,
      actorName: users.name,
      actorAvatar: users.avatarUrl,
      articleTitle: articles.title,
    })
    .from(notifications)
    .leftJoin(users, eq(notifications.actorId, users.id))
    .leftJoin(articles, eq(notifications.articleId, articles.id))
    .where(eq(notifications.userId, userId))
    .orderBy(desc(notifications.createdAt))
    .limit(limit);
}

export async function getUnreadNotificationCount(userId: number) {
  const db = await getDb();
  if (!db) return 0;

  const result = await db
    .select({ count: sql<number>`COUNT(*)` })
    .from(notifications)
    .where(
      and(eq(notifications.userId, userId), eq(notifications.isRead, false))
    );

  return Number(result[0]?.count ?? 0);
}

export async function markNotificationRead(
  userId: number,
  notificationId: number
) {
  const db = await getDb();
  if (!db) return;

  await db
    .update(notifications)
    .set({ isRead: true })
    .where(
      and(
        eq(notifications.id, notificationId),
        eq(notifications.userId, userId)
      )
    );
}

export async function markAllNotificationsRead(userId: number) {
  const db = await getDb();
  if (!db) return;

  await db
    .update(notifications)
    .set({ isRead: true })
    .where(
      and(eq(notifications.userId, userId), eq(notifications.isRead, false))
    );
}

// ─── Site Pages ─────────────────────────────────────────────────────────────

export async function getPageBySlug(slug: string) {
  const db = await getDb();
  if (!db) return undefined;
  const result = await db
    .select()
    .from(sitePages)
    .where(eq(sitePages.slug, slug))
    .limit(1);
  return result.length > 0 ? result[0] : undefined;
}

export async function updatePage(slug: string, title: string, content: string) {
  const db = await getDb();
  if (!db) return;
  if (slug === ABOUT_EDITORIAL_SLUG) {
    // The first save creates the editorial revision; subsequent saves edit it.
    await db.insert(sitePages).values({ slug, title, content }).onDuplicateKeyUpdate({ set: { title, content } });
    return;
  }
  await db
    .update(sitePages)
    .set({ title, content })
    .where(eq(sitePages.slug, slug));
}

export async function getAllPages() {
  const db = await getDb();
  if (!db) return [];
  return db.select().from(sitePages);
}

// ─── Contact Messages ───────────────────────────────────────────────────────

export async function createContactMessage(
  name: string,
  email: string,
  subject: string,
  message: string
) {
  const db = await getDb();
  if (!db) return;
  await db.insert(contactMessages).values({ name, email, subject, message });
}

export async function getContactMessages() {
  const db = await getDb();
  if (!db) return [];
  return db
    .select()
    .from(contactMessages)
    .orderBy(desc(contactMessages.createdAt));
}

export async function markMessageRead(id: number) {
  const db = await getDb();
  if (!db) return;
  await db
    .update(contactMessages)
    .set({ isRead: true })
    .where(eq(contactMessages.id, id));
}

export async function deleteContactMessage(id: number) {
  const db = await getDb();
  if (!db) return;
  await db.delete(contactMessages).where(eq(contactMessages.id, id));
}

// ─── Site Settings ──────────────────────────────────────────────────────────

export async function getSetting(key: string): Promise<string | undefined> {
  const db = await getDb();
  if (!db) return undefined;
  const result = await db
    .select()
    .from(siteSettings)
    .where(eq(siteSettings.key, key))
    .limit(1);
  return result.length > 0 ? result[0].value : undefined;
}

export async function setSetting(key: string, value: string) {
  const db = await getDb();
  if (!db) return;
  await db
    .insert(siteSettings)
    .values({ key, value })
    .onDuplicateKeyUpdate({ set: { value } });
}

export async function isUnderConstruction(): Promise<boolean> {
  const value = await getSetting("isUnderConstruction");
  return value === "true";
}

// ─── PDF Resources ──────────────────────────────────────────────────────────

export async function createPdfResource(title: string, pdfUrl: string) {
  const db = await getDb();
  if (!db) return;
  await db.insert(pdfResources).values({ title, pdfUrl });
}

export async function getPdfResources() {
  const db = await getDb();
  if (!db) return [];
  return db.select().from(pdfResources).orderBy(desc(pdfResources.createdAt));
}

export async function deletePdfResource(id: number) {
  const db = await getDb();
  if (!db) return;
  await db.delete(pdfResources).where(eq(pdfResources.id, id));
}

// ─── User Muting ────────────────────────────────────────────────────────────

export async function muteUser(userId: number) {
  const db = await getDb();
  if (!db) return;
  await db.update(users).set({ isMuted: true }).where(eq(users.id, userId));
}

export async function unmuteUser(userId: number) {
  const db = await getDb();
  if (!db) return;
  await db.update(users).set({ isMuted: false }).where(eq(users.id, userId));
}

export async function isUserMuted(userId: number): Promise<boolean> {
  const db = await getDb();
  if (!db) return false;
  const result = await db
    .select()
    .from(users)
    .where(eq(users.id, userId))
    .limit(1);
  return result.length > 0 ? result[0].isMuted : false;
}

// ─── Article Drafts ─────────────────────────────────────────────────────────

export async function getUserDrafts(userId: number) {
  const db = await getDb();
  if (!db) return [];
  return db
    .select({
      id: articles.id,
      title: articles.title,
      excerpt: articles.excerpt,
      coverImageUrl: articles.coverImageUrl,
      authorId: articles.authorId,
      createdAt: articles.createdAt,
      updatedAt: articles.updatedAt,
      isPublished: articles.isPublished,
    })
    .from(articles)
    .where(and(eq(articles.authorId, userId), eq(articles.isPublished, false)))
    .orderBy(desc(articles.updatedAt));
}

export async function getUnifiedUserDrafts(
  userId: number,
  includeNewsDrafts = false
) {
  const communityDrafts = (await getUserDrafts(userId)).map(draft => ({
    ...draft,
    type: "article" as const,
    label: "Article Draft",
    category: null as string | null,
    subtitle: null as string | null,
    tags: [] as string[],
  }));

  if (!includeNewsDrafts) {
    return communityDrafts;
  }

  const db = await getDb();
  if (!db) return communityDrafts;

  const newsDrafts = await db
    .select({
      id: newsArticles.id,
      title: newsArticles.title,
      subtitle: newsArticles.subtitle,
      excerpt: newsArticles.excerpt,
      coverImageUrl: newsArticles.coverImageUrl,
      attributions: newsArticles.attributions,
      authorId: newsArticles.authorId,
      authorName: newsArticles.authorName,
      authorXUrl: newsArticles.authorXUrl,
      category: newsArticles.category,
      tags: newsArticles.tags,
      createdAt: newsArticles.createdAt,
      updatedAt: newsArticles.updatedAt,
      isPublished: newsArticles.isPublished,
    })
    .from(newsArticles)
    .where(
      and(eq(newsArticles.authorId, userId), eq(newsArticles.status, "draft"))
    )
    .orderBy(desc(newsArticles.updatedAt));

  return [
    ...communityDrafts,
    ...newsDrafts.map(draft => ({
      ...draft,
      type: "news" as const,
      label: "News Draft",
      tags: parseNewsTags(draft.tags),
    })),
  ].sort(
    (a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime()
  );
}

export async function publishArticle(articleId: number) {
  const db = await getDb();
  if (!db) return;
  await db
    .update(articles)
    .set({ isPublished: true })
    .where(eq(articles.id, articleId));
}

export async function incrementViewCount(articleId: number) {
  const db = await getDb();
  if (!db) return;
  await db
    .update(articles)
    .set({ viewCount: sql`viewCount + 1` })
    .where(and(eq(articles.id, articleId), eq(articles.isPublished, true)));
}
