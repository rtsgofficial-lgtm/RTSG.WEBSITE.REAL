import type { Request } from "express";
import { publicNewsArticle, sanitizeNewsHtml, safeNewsUrl } from "./_core/newsHtml";
import { createArchiveRouter } from "./archive/router";
import {
  EDITABLE_GLOBE_PROFILE_FIELDS,
  GLOBE_PROFILES,
  type EditableGlobeProfileField,
} from "@shared/globeProfiles";
import { NEWS_CATEGORIES, normalizeNewsCategory } from "@shared/newsCategories";
import { createArticleSlug } from "@shared/newsSlugs";
import { getSessionCookieOptions, ACCOUNT_COOKIE_NAME } from "./_core/cookies";
import { systemRouter } from "./_core/systemRouter";
import {
  publicProcedure,
  protectedProcedure,
  adminProcedure,
  router,
} from "./_core/trpc";
import { TRPCError } from "@trpc/server";
import { z } from "zod";
import * as db from "./db";
import {
  sendContactNotificationEmail,
  isAccountEmailConfigured,
  sendPasswordResetEmail,
  sendResendHelloWorldEmail,
} from "./_core/resendEmail";
import { getLatestSubstackPost, getRecentSubstackPosts } from "./_core/substack";
import { parseYouTubeFeed } from "./_core/youtubeFeed";
import {
  createDonationCheckoutSession,
  createShopCheckoutSession,
  getCheckoutReturnStatus,
  getRequestOrigin,
  getShopProduct,
  listShopProducts,
  updateShopProductCopy,
} from "./_core/stripeCheckout";
import { storagePut } from "./storage";
import crypto from "crypto";
import { ENV } from "./_core/env";
import { ADMIN_COOKIE, ADMIN_SESSION_TTL, adminCookieOptions, hashAdminPassword, verifyAdminPassword, readAdminToken } from "./_core/adminSecurity";
import { safeImage, enforceUploadQuota, decodeUpload, MAX_IMAGE_BASE64 } from "./_core/safeImage";
import { hashVerifiedPassword, verifyAccountPassword, hashRecoveryToken } from "./_core/accountSecurity";
import {
  CODEX_PUBLISHER_SCOPES,
  createCodexPublisherToken as createPublisherToken,
} from "./_core/codexPublisher";

// ─── Role-based middleware ──────────────────────────────────────────────────

const ARTICLE_LIMIT_PER_USER = 50;
const ARTICLE_SPAM_WINDOW_MS = 10 * 60 * 1000;
const ARTICLE_SPAM_LIMIT = 5;
const COMMENT_SPAM_WINDOW_MS = 60 * 1000;
const COMMENT_SPAM_LIMIT = 8;
const COMBINED_SPAM_WINDOW_MS = 5 * 60 * 1000;
const COMBINED_SPAM_LIMIT = 15;
const LOGIN_MAX_FAILED_ATTEMPTS = 5;
const AUTH_LOCKOUT_MS = 30 * 60 * 1000;
const ADMIN_LOGIN_MAX_FAILED_ATTEMPTS = 3;
const ADMIN_AUTH_LOCKOUT_MS = 60 * 60 * 1000;
const PASSWORD_RESET_TOKEN_MS = 30 * 60 * 1000;
const PASSWORD_RESET_MAX_REQUESTS = 3;
const PASSWORD_RESET_WINDOW_MS = 30 * 60 * 1000;
const PASSWORD_RESET_RESPONSE =
  "If an account exists for that email, a reset link will be sent shortly.";
const newsCategorySchema = z.enum(NEWS_CATEGORIES);
const newsStatusSchema = z.enum(["draft", "published"]);
const newsTagsSchema = z
  .array(z.string().trim().min(1).max(48))
  .max(12)
  .optional()
  .default([]);
const turnstileTokenSchema = z.string().min(1).max(2048);

function getWorldProfileSettingKey(
  profileId: string,
  field: EditableGlobeProfileField
) {
  return `worldProfile:${profileId}:${field}`;
}

async function listEditableGlobeProfiles() {
  return Promise.all(
    GLOBE_PROFILES.map(async profile => {
      const entries = await Promise.all(
        EDITABLE_GLOBE_PROFILE_FIELDS.map(async field => {
          const value = await db.getSetting(
            getWorldProfileSettingKey(profile.id, field)
          );
          return [field, value] as const;
        })
      );
      const overrides = entries.reduce<
        Partial<Record<EditableGlobeProfileField, string>>
      >((nextOverrides, [field, value]) => {
        if (value !== undefined) {
          nextOverrides[field] = value;
        }
        return nextOverrides;
      }, {});

      return {
        ...profile,
        ...overrides,
      };
    })
  );
}

type PostKind = "article" | "comment";
type SpamTracker = { articleTimes: number[]; commentTimes: number[] };

const postSpamTrackers = new Map<number, SpamTracker>();

function trimRecent(timestamps: number[], now: number, windowMs: number) {
  return timestamps.filter(timestamp => now - timestamp <= windowMs);
}

async function checkSpamAndAutoMute(
  user: { id: number; role: "user" | "admin" | "moderator" },
  kind: PostKind
) {
  if (user.role === "admin" || user.role === "moderator") {
    return;
  }

  const now = Date.now();
  const tracker = postSpamTrackers.get(user.id) ?? {
    articleTimes: [],
    commentTimes: [],
  };
  const maxWindowMs = Math.max(
    ARTICLE_SPAM_WINDOW_MS,
    COMMENT_SPAM_WINDOW_MS,
    COMBINED_SPAM_WINDOW_MS
  );

  tracker.articleTimes = trimRecent(tracker.articleTimes, now, maxWindowMs);
  tracker.commentTimes = trimRecent(tracker.commentTimes, now, maxWindowMs);

  if (kind === "article") {
    tracker.articleTimes.push(now);
  } else {
    tracker.commentTimes.push(now);
  }

  const recentArticleCount = trimRecent(
    tracker.articleTimes,
    now,
    ARTICLE_SPAM_WINDOW_MS
  ).length;
  const recentCommentCount = trimRecent(
    tracker.commentTimes,
    now,
    COMMENT_SPAM_WINDOW_MS
  ).length;
  const recentCombinedCount =
    trimRecent(tracker.articleTimes, now, COMBINED_SPAM_WINDOW_MS).length +
    trimRecent(tracker.commentTimes, now, COMBINED_SPAM_WINDOW_MS).length;

  postSpamTrackers.set(user.id, tracker);

  const isSpamming =
    recentArticleCount > ARTICLE_SPAM_LIMIT ||
    recentCommentCount > COMMENT_SPAM_LIMIT ||
    recentCombinedCount > COMBINED_SPAM_LIMIT;

  if (isSpamming) {
    postSpamTrackers.delete(user.id);
    await db.muteUser(user.id);
    throw new TRPCError({
      code: "FORBIDDEN",
      message:
        "Your account was automatically muted because it posted too frequently. Please contact an admin if this was a mistake.",
    });
  }
}

const modProcedure = protectedProcedure.use(({ ctx, next }) => {
  if (ctx.user.role !== "admin" && ctx.user.role !== "moderator") {
    throw new TRPCError({
      code: "FORBIDDEN",
      message: "Moderator access required",
    });
  }
  return next({ ctx });
});

function normalizeEmail(email: string) {
  return email.trim().toLowerCase();
}

function createPasswordResetUrl(token: string): string {
  const baseUrl = process.env.PASSWORD_RESET_BASE_URL?.trim() || ENV.siteUrl;
  const url = new URL("/reset-password", baseUrl);
  if (ENV.isProduction && (url.protocol !== "https:" || !["rtsg.org", "www.rtsg.org", "news.rtsg.org"].includes(url.hostname))) {
    throw new Error("Invalid account recovery origin");
  }
  // Fragments are not sent to the web server or its access logs.
  url.hash = new URLSearchParams({ token }).toString();
  return url.toString();
}

function assertAccountEmailAvailable() {
  // Check configuration before looking up an account, so an outage cannot
  // become an account-enumeration signal.
  if (!isAccountEmailConfigured()) {
    console.error("[Auth] Account email is not configured (RESEND_API / RESEND_API_KEY)");
    throw new TRPCError({ code: "SERVICE_UNAVAILABLE", message: "Account email is temporarily unavailable. Please try again later." });
  }
  try { createPasswordResetUrl("configuration-check"); }
  catch {
    console.error("[Auth] Invalid account recovery URL configuration");
    throw new TRPCError({ code: "SERVICE_UNAVAILABLE", message: "Account email is temporarily unavailable. Please try again later." });
  }
}

async function issueAccountEmail(user: { id: number; email: string | null }, setup = false) {
  if (!user.email) return;
  const email = normalizeEmail(user.email);
  const token = crypto.randomBytes(32).toString("base64url");
  const tokenHash = hashRecoveryToken(token);
  const resetUrl = createPasswordResetUrl(token);
  await db.createPasswordResetToken({
    userId: user.id, email, tokenHash,
    expiresAt: new Date(Date.now() + PASSWORD_RESET_TOKEN_MS),
  });
  try {
    const result = await sendPasswordResetEmail({ email, resetUrl, setup });
    // Provider message ID allows delivery diagnosis without logging the recipient
    // or raw reset token.
    console.info("[Auth] Account email accepted by Resend", { messageId: result.id, setup });
  } catch (error) {
    // Do not revoke an older working link when this send fails.
    await db.invalidatePasswordResetToken(tokenHash);
    console.error("[Auth] Account email delivery failed", {
      reason: error instanceof Error && /^Resend account email rejected \([a-z_]+, \d+\)$/.test(error.message)
        ? error.message : "mail provider unavailable",
    });
  }
}

function formatLockoutMessage(lockedUntil: Date) {
  const minutes = Math.max(
    1,
    Math.ceil((lockedUntil.getTime() - Date.now()) / (60 * 1000))
  );
  return `Too many failed login attempts. Please wait ${minutes} minute${minutes === 1 ? "" : "s"} before trying again.`;
}

function extractMentionHandles(content: string) {
  const handles = new Set<string>();
  const mentionPattern = /(^|[\s([{])@([a-z0-9][a-z0-9_-]{1,31})\b/gi;
  let match: RegExpExecArray | null;

  while ((match = mentionPattern.exec(content)) !== null) {
    handles.add(match[2].toLowerCase());
  }

  return Array.from(handles);
}

function normalizeNewsTags(tags: string[]) {
  return Array.from(new Set(tags.map(tag => tag.trim()).filter(Boolean))).slice(
    0,
    12
  );
}

function normalizeNewsAuthorName(authorName?: string | null) {
  return authorName?.trim().slice(0, 128) || "RTSG";
}

function normalizeNewsAuthorXUrl(authorXUrl?: string | null) {
  const value = authorXUrl?.trim();
  if (!value) return null;

  const handle = value.match(/^@?([A-Za-z0-9_]{1,15})$/)?.[1];
  if (handle) return `https://x.com/${handle}`;

  try {
    const url = new URL(
      /^[a-z]+:\/\//i.test(value) ? value : `https://${value}`
    );
    const hostname = url.hostname.replace(/^www\./, "").toLowerCase();
    if (hostname !== "x.com" && hostname !== "twitter.com") return null;
    url.protocol = "https:";
    return url.toString().slice(0, 512);
  } catch {
    return null;
  }
}

function getExpectedTurnstileHostnames() {
  const configured = (process.env.TURNSTILE_HOSTNAMES ?? "")
    .split(",")
    .map(hostname => hostname.trim().toLowerCase())
    .filter(Boolean);
  const hostnames = new Set(
    configured.length > 0
      ? configured
      : ["rtsg.org", "www.rtsg.org", "news.rtsg.org"]
  );

  if (!ENV.isProduction) {
    hostnames.add("localhost");
    hostnames.add("127.0.0.1");
  } else {
    hostnames.delete("localhost");
    hostnames.delete("127.0.0.1");
  }

  return hostnames;
}

async function verifyTurnstileToken(
  ctx: { req: any },
  token: string,
  expectedAction: string
) {
  const secret = process.env.TURNSTILE_SECRET?.trim();
  const expectedHostnames = getExpectedTurnstileHostnames();

  if (!secret) {
    if (ENV.isProduction) {
      throw new TRPCError({
        code: "FORBIDDEN",
        message: "Security verification is not configured.",
      });
    }
    return;
  }

  if (!token || token.length > 2048 || expectedHostnames.size === 0) {
    throw new TRPCError({
      code: "FORBIDDEN",
      message: "Security verification failed.",
    });
  }

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 10_000);

  try {
    const response = await fetch(
      "https://challenges.cloudflare.com/turnstile/v0/siteverify",
      {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        signal: controller.signal,
        body: new URLSearchParams({
          secret,
          response: token,
          remoteip: getRequestIp(ctx) ?? "",
        }),
      }
    );

    if (!response.ok) {
      throw new Error(`siteverify ${response.status}`);
    }

    const result = (await response.json()) as {
      success?: boolean;
      action?: string;
      hostname?: string;
    };
    const hostname = result.hostname?.toLowerCase();

    if (
      !result.success ||
      result.action !== expectedAction ||
      !hostname ||
      !expectedHostnames.has(hostname)
    ) {
      throw new Error("siteverify rejected token");
    }
  } catch {
    throw new TRPCError({
      code: "FORBIDDEN",
      message: "Security verification failed.",
    });
  } finally {
    clearTimeout(timeout);
  }
}

async function setSessionCookie(
  ctx: any,
  user: NonNullable<Awaited<ReturnType<typeof db.getUserById>>>,
  verifiedPasswordHash: string
) {
  const sessionLifetime = user.role === "admin" ? 8 * 60 * 60 * 1000 : user.role === "moderator" ? 24 * 60 * 60 * 1000 : 30 * 24 * 60 * 60 * 1000;
  const sessionToken = await import("./_core/sdk").then(({ sdk }) =>
    sdk.createSessionToken(user.openId, {
      name: user.name || "",
      passwordHash: verifiedPasswordHash,
      expiresInMs: sessionLifetime,
    })
  );

  const cookieOptions = getSessionCookieOptions(ctx.req);

  ctx.res.cookie(ACCOUNT_COOKIE_NAME, sessionToken, {
    ...cookieOptions,
    maxAge: sessionLifetime,
  });
}

function createNewsArticleUrl(
  req: Parameters<typeof getRequestOrigin>[0],
  articleId: number,
  title: string
) {
  const origin = getRequestOrigin(req).replace(/\/+$/, "");
  const host = req.hostname.toLowerCase();
  const slug = createArticleSlug(title);
  if (["rtsg.org", "www.rtsg.org", "news.rtsg.org"].includes(host)) {
    return `https://news.rtsg.org/articles/${articleId}/${slug}`;
  }
  const path =
    host === "news.rtsg.org"
      ? `/articles/${articleId}/${slug}`
      : `/news/articles/${articleId}/${slug}`;
  return `${origin}${path}`;
}

// ─── Admin session tokens (in-memory store for server-side validation) ──────

const adminSessions = new Map<
  string,
  { username: string; createdAt: number }
>();
const fallbackAdminLoginAttempts = new Map<
  string,
  {
    failedAttemptCount: number;
    lockedUntil: number | null;
    lastFailedAt: number;
  }
>();

function normalizeAdminUsername(username: string) {
  return username.trim().toLowerCase();
}

function getFallbackAdminLoginLockout(username: string) {
  const key = normalizeAdminUsername(username);
  const attempt = fallbackAdminLoginAttempts.get(key);

  if (!attempt?.lockedUntil) return null;

  if (attempt.lockedUntil <= Date.now()) {
    fallbackAdminLoginAttempts.delete(key);
    return null;
  }

  return new Date(attempt.lockedUntil);
}

function recordFallbackFailedAdminLogin(username: string) {
  const key = normalizeAdminUsername(username);
  const now = Date.now();
  const existing = fallbackAdminLoginAttempts.get(key);
  const failedAttemptCount = (existing?.failedAttemptCount ?? 0) + 1;
  const lockedUntil =
    failedAttemptCount >= ADMIN_LOGIN_MAX_FAILED_ATTEMPTS
      ? now + ADMIN_AUTH_LOCKOUT_MS
      : null;

  fallbackAdminLoginAttempts.set(key, {
    failedAttemptCount,
    lockedUntil,
    lastFailedAt: now,
  });

  return {
    failedAttemptCount,
    lockedUntil: lockedUntil ? new Date(lockedUntil) : null,
  };
}

function clearFallbackAdminLoginFailures(username: string) {
  fallbackAdminLoginAttempts.delete(normalizeAdminUsername(username));
}

function cleanExpiredSessions() {
  const now = Date.now();
  const TTL = ADMIN_SESSION_TTL;
  Array.from(adminSessions.entries()).forEach(([token, session]) => {
    if (now - session.createdAt > TTL) {
      adminSessions.delete(token);
    }
  });
}

function validateAdminToken(token: string | undefined): boolean {
  if (!token) return false;
  cleanExpiredSessions();
  return adminSessions.has(token);
}

function getAdminSessionByToken(token: string | undefined) {
  if (!token) return null;
  cleanExpiredSessions();
  return adminSessions.get(token) ?? null;
}

export function isDashboardAuthenticated(req: Request) {
  return validateAdminToken(readAdminToken(req));
}

function getHeaderValue(value: string | string[] | undefined) {
  return Array.isArray(value) ? value[0] : value;
}

function getRequestIp(ctx: { req: any }) {
  const forwardedFor = getHeaderValue(ctx.req.headers["x-forwarded-for"]);
  return (
    forwardedFor?.split(",")[0]?.trim() ||
    ctx.req.ip ||
    ctx.req.socket?.remoteAddress ||
    null
  );
}

function getRequestUserAgent(ctx: { req: any }) {
  return getHeaderValue(ctx.req.headers["user-agent"]) ?? null;
}

function getAdminActor(ctx: { req: any; user: any }) {
  const authHeader = readAdminToken(ctx.req);
  const dashboardSession = getAdminSessionByToken(authHeader);

  if (dashboardSession) {
    return {
      actorType: "dashboard",
      actorUsername: dashboardSession.username,
      actorUserId: null,
      actorRole: "admin",
    };
  }

  if (
    ctx.user &&
    (ctx.user.role === "admin" || ctx.user.role === "moderator")
  ) {
    return {
      actorType: "user",
      actorUsername: ctx.user.email || ctx.user.name || `user:${ctx.user.id}`,
      actorUserId: ctx.user.id,
      actorRole: ctx.user.role,
    };
  }

  return {
    actorType: "unknown",
    actorUsername: null,
    actorUserId: null,
    actorRole: null,
  };
}

async function logAdminAction(
  ctx: { req: any; user: any },
  input: {
    action: string;
    targetType?: string | null;
    targetId?: string | number | null;
    metadata?: Record<string, unknown> | null;
  }
) {
  const actor = getAdminActor(ctx);

  try {
    await db.createAdminActionLog({
      ...actor,
      action: input.action,
      targetType: input.targetType,
      targetId: input.targetId,
      metadata: input.metadata,
      ipAddress: getRequestIp(ctx),
      userAgent: getRequestUserAgent(ctx),
    });
  } catch (error) {
    console.error("[AdminAudit] Failed to record admin action:", error);
  }
}

async function logAdminAuthAction(
  ctx: { req: any; user: any },
  action: string,
  username: string,
  metadata?: Record<string, unknown>
) {
  try {
    await db.createAdminActionLog({
      actorType: "admin_auth",
      actorUsername: normalizeAdminUsername(username),
      actorRole: "admin",
      action,
      targetType: "admin_session",
      targetId: normalizeAdminUsername(username),
      metadata,
      ipAddress: getRequestIp(ctx),
      userAgent: getRequestUserAgent(ctx),
    });
  } catch (error) {
    console.error("[AdminAudit] Failed to record admin auth action:", error);
  }
}

// ─── YouTube Data API helpers ───────────────────────────────────────────────

type LatestYouTubeVideo = {
  videoId: string;
  title: string | null;
  thumbnail: string | null;
  publishedTimeText: string | null;
  embedUrl: string;
  source: "api" | "manual" | "rss";
};

let youtubeCache: {
  expiresAt: number;
  data: LatestYouTubeVideo[];
} | null = null;

const YOUTUBE_CACHE_TTL_MS = 30 * 60 * 1000;
const YOUTUBE_FETCH_TIMEOUT_MS = 5_000;

function extractYouTubeVideoId(url: string): string | null {
  const match = url.match(/(?:v=|youtu\.be\/|embed\/)([\w-]{11})/);
  return match?.[1] ?? null;
}

function formatPublishedTime(publishedAt?: string): string | null {
  if (!publishedAt) return null;

  const publishedDate = new Date(publishedAt);
  if (Number.isNaN(publishedDate.getTime())) return null;

  const diffDays = Math.floor(
    (Date.now() - publishedDate.getTime()) / (1000 * 60 * 60 * 24)
  );

  if (diffDays <= 0) return "today";
  if (diffDays === 1) return "1 day ago";
  if (diffDays < 30) return `${diffDays} days ago`;

  const diffMonths = Math.floor(diffDays / 30);
  if (diffMonths === 1) return "1 month ago";
  if (diffMonths < 12) return `${diffMonths} months ago`;

  const diffYears = Math.floor(diffDays / 365);
  if (diffYears === 1) return "1 year ago";
  return `${diffYears} years ago`;
}

async function fetchJson<T>(url: URL): Promise<T> {
  const response = await fetch(url, {
    signal: AbortSignal.timeout(YOUTUBE_FETCH_TIMEOUT_MS),
  });

  if (!response.ok) {
    const detail = await response.text().catch(() => "");
    throw new Error(
      `YouTube API request failed: ${response.status} ${response.statusText}${detail ? ` - ${detail}` : ""}`
    );
  }

  return response.json() as Promise<T>;
}

async function getYouTubeUploadsPlaylistId(apiKey: string): Promise<string> {
  const directUploadsPlaylistId = process.env.YOUTUBE_UPLOADS_PLAYLIST_ID;

  if (directUploadsPlaylistId) {
    return directUploadsPlaylistId;
  }

  const channelId = process.env.YOUTUBE_CHANNEL_ID;
  const channelHandle = process.env.YOUTUBE_CHANNEL_HANDLE || "@RTSG_Main";

  const url = new URL("https://www.googleapis.com/youtube/v3/channels");
  url.searchParams.set("part", "contentDetails");
  url.searchParams.set("key", apiKey);

  if (channelId) {
    url.searchParams.set("id", channelId);
  } else {
    url.searchParams.set("forHandle", channelHandle);
  }

  const data = await fetchJson<{
    items?: Array<{
      contentDetails?: {
        relatedPlaylists?: {
          uploads?: string;
        };
      };
    }>;
  }>(url);

  const uploadsPlaylistId =
    data.items?.[0]?.contentDetails?.relatedPlaylists?.uploads;

  if (!uploadsPlaylistId) {
    throw new Error("Could not find YouTube uploads playlist ID.");
  }

  return uploadsPlaylistId;
}

async function fetchRecentYouTubeVideosFromApi(): Promise<LatestYouTubeVideo[]> {
  const apiKey = process.env.YOUTUBE_API_KEY;

  if (!apiKey) {
    console.warn("[YouTube] Missing YOUTUBE_API_KEY");
    return [];
  }

  const uploadsPlaylistId = await getYouTubeUploadsPlaylistId(apiKey);

  const url = new URL("https://www.googleapis.com/youtube/v3/playlistItems");
  url.searchParams.set("part", "snippet");
  url.searchParams.set("playlistId", uploadsPlaylistId);
  url.searchParams.set("maxResults", "6");
  url.searchParams.set("key", apiKey);

  const data = await fetchJson<{
    items?: Array<{
      snippet?: {
        title?: string;
        publishedAt?: string;
        thumbnails?: {
          default?: { url?: string };
          medium?: { url?: string };
          high?: { url?: string };
          standard?: { url?: string };
          maxres?: { url?: string };
        };
        resourceId?: {
          videoId?: string;
        };
      };
    }>;
  }>(url);

  return (data.items ?? []).flatMap(({ snippet }): LatestYouTubeVideo[] => {
    const videoId = snippet?.resourceId?.videoId;
    if (!videoId || /^(private|deleted) video$/i.test(snippet?.title ?? "")) return [];
    return [{
      videoId,
      title: snippet?.title || null,
      thumbnail:
        snippet?.thumbnails?.maxres?.url ||
        snippet?.thumbnails?.standard?.url ||
        snippet?.thumbnails?.high?.url ||
        snippet?.thumbnails?.medium?.url ||
        snippet?.thumbnails?.default?.url ||
        null,
      publishedTimeText: formatPublishedTime(snippet?.publishedAt),
      embedUrl: `https://www.youtube.com/embed/${videoId}`,
      source: "api",
    }];
  });
}

async function fetchYouTubeOEmbed(
  videoId: string
): Promise<{ title: string | null; thumbnail: string | null }> {
  const url = new URL("https://www.youtube.com/oembed");
  url.searchParams.set("url", `https://www.youtube.com/watch?v=${videoId}`);
  url.searchParams.set("format", "json");

  try {
    const data = await fetchJson<{
      title?: string;
      thumbnail_url?: string;
    }>(url);

    return {
      title: data.title || null,
      thumbnail: data.thumbnail_url || null,
    };
  } catch (err) {
    console.warn(
      "[YouTube] Failed to fetch manual video oEmbed metadata:",
      err
    );
    return { title: null, thumbnail: null };
  }
}

async function getManualFeaturedVideo(): Promise<LatestYouTubeVideo | null> {
  const configuredUrl = await db.getSetting("featuredVideoUrl");

  if (!configuredUrl) {
    return null;
  }

  const videoId = extractYouTubeVideoId(configuredUrl);

  if (!videoId) {
    return null;
  }

  const metadata = await fetchYouTubeOEmbed(videoId);

  return {
    videoId,
    title: metadata.title,
    thumbnail: metadata.thumbnail,
    publishedTimeText: null,
    embedUrl: `https://www.youtube.com/embed/${videoId}`,
    source: "manual",
  };
}

async function fetchRecentYouTubeVideosFromFeed(): Promise<LatestYouTubeVideo[]> {
  // The public RTSG channel, with the existing deployment override still honored.
  const channelId = process.env.YOUTUBE_CHANNEL_ID || "UCqZp0fjiYvVaTTHpDvfE-Vw";
  const url = new URL("https://www.youtube.com/feeds/videos.xml");
  url.searchParams.set("channel_id", channelId);
  const response = await fetch(url, {
    headers: { Accept: "application/atom+xml, application/xml" },
    signal: AbortSignal.timeout(YOUTUBE_FETCH_TIMEOUT_MS),
  });
  if (!response.ok) throw new Error(`YouTube public feed returned ${response.status}`);
  return parseYouTubeFeed(await response.text()).map(video => ({
    videoId: video.videoId,
    title: video.title,
    thumbnail: video.thumbnail,
    publishedTimeText: formatPublishedTime(video.publishedAt),
    embedUrl: `https://www.youtube.com/embed/${video.videoId}`,
    source: "rss",
  }));
}

/** Shared cache so opening About does not duplicate the homepage's YouTube requests. */
async function getRecentYouTubeVideos(): Promise<LatestYouTubeVideo[]> {
  if (youtubeCache && youtubeCache.expiresAt > Date.now()) return youtubeCache.data;
  let videos: LatestYouTubeVideo[] = [];
  try {
    videos = await fetchRecentYouTubeVideosFromApi();
  } catch (error) {
    console.warn("[YouTube] Recent videos unavailable:", error);
  }
  if (!videos.length) {
    // Preserve the administrator's manually featured video as the first item.
    const [featured, feed] = await Promise.all([
      getManualFeaturedVideo().catch(error => {
        console.warn("[YouTube] Manual video unavailable:", error);
        return null;
      }),
      fetchRecentYouTubeVideosFromFeed().catch(error => {
        console.warn("[YouTube] Public feed unavailable:", error);
        return [];
      }),
    ]);
    videos = [...(featured ? [featured] : []), ...feed.filter(video => video.videoId !== featured?.videoId)].slice(0, 6);
  }
  youtubeCache = {
    expiresAt: Date.now() + (videos.length ? YOUTUBE_CACHE_TTL_MS : 60_000),
    data: videos,
  };
  return videos;
}

// ─── Admin-session-protected procedure ──────────────────────────────────────

const dashboardProcedure = publicProcedure.use(({ ctx, next }) => {
  if (ctx.user?.role === "admin") {
    return next({ ctx });
  }
  const authHeader = readAdminToken(ctx.req);
  if (getAdminSessionByToken(authHeader)) {
    return next({ ctx });
  }
  throw new TRPCError({ code: "FORBIDDEN", message: "Admin access required" });
});

export const appRouter = router({
  archive: createArchiveRouter(dashboardProcedure),
  system: systemRouter,

  auth: router({
    register: publicProcedure
      .input(z.object({
        name: z.string().trim().min(1).max(100),
        email: z.string().trim().email().max(320),
        // Older clients may still submit a password. Never store or use it.
        password: z.string().max(1024).optional(),
        turnstileToken: turnstileTokenSchema,
      }))
      .mutation(async ({ input, ctx }) => {
        await verifyTurnstileToken(ctx, input.turnstileToken, "register");
        assertAccountEmailAvailable();
        const email = normalizeEmail(input.email);
        const user = await db.reserveNewAccount({ name: input.name, email });
        if (user && await db.shouldAllowPasswordResetRequest(email, PASSWORD_RESET_MAX_REQUESTS, PASSWORD_RESET_WINDOW_MS)) {
          await issueAccountEmail(user, true);
        }
        // Existing addresses are not modified and no cookie is issued. Use the
        // same response for existing and new addresses to limit enumeration.
        return { success: true, message: "If this address can be registered, a verification link will be sent. Already have an account? Use Forgot password to regain access." };
      }),

    login: publicProcedure
      .input(
        z.object({
          email: z.string().trim().email().max(320),
          password: z.string().min(1).max(1024),
          turnstileToken: turnstileTokenSchema,
        })
      )
      .mutation(async ({ input, ctx }) => {
        await verifyTurnstileToken(ctx, input.turnstileToken, "login");

        const email = normalizeEmail(input.email);
        const rateLimit = await db.getLoginRateLimit(email);

        if (
          rateLimit?.lockedUntil &&
          rateLimit.lockedUntil.getTime() > Date.now()
        ) {
          throw new TRPCError({
            code: "TOO_MANY_REQUESTS",
            message: formatLockoutMessage(rateLimit.lockedUntil),
          });
        }

        const credential = await db.getUserCredentialByEmail(email);

        if (
          !credential ||
          normalizeEmail(credential.email) !== email ||
          !verifyAccountPassword(input.password, credential.passwordHash)
        ) {
          const failedAttempt = await db.recordFailedLoginAttempt(
            email,
            LOGIN_MAX_FAILED_ATTEMPTS,
            AUTH_LOCKOUT_MS
          );

          if (
            failedAttempt?.lockedUntil &&
            failedAttempt.lockedUntil.getTime() > Date.now()
          ) {
            throw new TRPCError({
              code: "TOO_MANY_REQUESTS",
              message: formatLockoutMessage(failedAttempt.lockedUntil),
            });
          }

          throw new TRPCError({
            code: "UNAUTHORIZED",
            message: "Invalid email or password. If you haven’t verified your account yet, use Forgot password.",
          });
        }

        const user = await db.getUserById(credential.userId);

        if (!user || !user.email || normalizeEmail(user.email) !== email) {
          await db.recordFailedLoginAttempt(
            email,
            LOGIN_MAX_FAILED_ATTEMPTS,
            AUTH_LOCKOUT_MS
          );
          throw new TRPCError({
            code: "UNAUTHORIZED",
            message: "Invalid email or password. If you haven’t verified your account yet, use Forgot password.",
          });
        }

        await db.clearLoginFailures(email);
        await db.updateUserLastSignedIn(user.id);
        await setSessionCookie(ctx, user, credential.passwordHash);

        return { success: true, user };
      }),

    requestPasswordReset: publicProcedure
      .input(z.object({
        email: z.string().trim().email().max(320),
        turnstileToken: turnstileTokenSchema,
      }))
      .mutation(async ({ input, ctx }) => {
        await verifyTurnstileToken(ctx, input.turnstileToken, "password_reset");
        assertAccountEmailAvailable();
        const email = normalizeEmail(input.email);
        if (await db.shouldAllowPasswordResetRequest(email, PASSWORD_RESET_MAX_REQUESTS, PASSWORD_RESET_WINDOW_MS)) {
          const user = await db.getRecoverableUserByEmail(email);
          // Also recover genuine legacy accounts without a local credential.
          // Multiple matching user records or inconsistent credentials fail closed.
          if (user) await issueAccountEmail(user, user.loginMethod === "email-pending");
        }
        return { success: true, message: PASSWORD_RESET_RESPONSE };
      }),

    confirmPasswordReset: publicProcedure
      .input(z.object({
        token: z.string().regex(/^[A-Za-z0-9_-]{43}$/),
        password: z.string().min(8).max(1024),
      }))
      .mutation(async ({ input }) => {
        const success = await db.completeVerifiedPasswordReset(
          hashRecoveryToken(input.token),
          () => hashVerifiedPassword(input.password)
        );
        if (!success) throw new TRPCError({
          code: "BAD_REQUEST",
          message: "This reset link is invalid or expired. Please request a new link.",
        });
        return { success: true };
      }),

    me: publicProcedure.query(opts => opts.ctx.user),

    logout: publicProcedure.mutation(({ ctx }) => {
      const cookieOptions = getSessionCookieOptions(ctx.req);
      ctx.res.clearCookie(ACCOUNT_COOKIE_NAME, cookieOptions);
      // Signing out of the website must also end any separate dashboard session
      // on this hostname.
      const adminToken = readAdminToken(ctx.req);
      if (adminToken) {
        adminSessions.delete(adminToken);
        ctx.res.clearCookie(ADMIN_COOKIE, adminCookieOptions);
      }
      return { success: true } as const;
    }),
  }),

  // ─── Admin Auth (separate username/password) ────────────────────────────

  adminAuth: router({
    login: publicProcedure
      .input(
        z.object({
          username: z.string().trim().min(1).max(100),
          password: z.string().min(1).max(1024),
          turnstileToken: turnstileTokenSchema,
        })
      )
      .mutation(async ({ input, ctx }) => {
        await verifyTurnstileToken(ctx, input.turnstileToken, "admin_login");

        const username = normalizeAdminUsername(input.username);
        const rateLimit = await db.getAdminLoginRateLimit(username);
        const lockedUntil =
          rateLimit?.lockedUntil && rateLimit.lockedUntil.getTime() > Date.now()
            ? rateLimit.lockedUntil
            : getFallbackAdminLoginLockout(username);

        if (lockedUntil) {
          await logAdminAuthAction(ctx, "admin.login_blocked", username, {
            failedAttemptCount: rateLimit?.failedAttemptCount ?? null,
            lockedUntil: lockedUntil.toISOString(),
          });
          throw new TRPCError({
            code: "TOO_MANY_REQUESTS",
            message: formatLockoutMessage(lockedUntil),
          });
        }

        const cred = await db.getAdminCredentialByUsername(input.username);

        const verification = cred ? await verifyAdminPassword(input.password, cred.passwordHash) : null;
        if (!cred || !verification?.valid) {
          const failedAttempt = await db.recordFailedAdminLoginAttempt(
            username,
            ADMIN_LOGIN_MAX_FAILED_ATTEMPTS,
            ADMIN_AUTH_LOCKOUT_MS
          );
          const fallbackFailedAttempt = failedAttempt
            ? null
            : recordFallbackFailedAdminLogin(username);
          const nextLockedUntil =
            failedAttempt?.lockedUntil &&
            failedAttempt.lockedUntil.getTime() > Date.now()
              ? failedAttempt.lockedUntil
              : (fallbackFailedAttempt?.lockedUntil ?? null);

          await logAdminAuthAction(ctx, "admin.login_failed", username, {
            failedAttemptCount:
              failedAttempt?.failedAttemptCount ??
              fallbackFailedAttempt?.failedAttemptCount ??
              null,
            lockedUntil: nextLockedUntil?.toISOString() ?? null,
          });

          if (nextLockedUntil) {
            throw new TRPCError({
              code: "TOO_MANY_REQUESTS",
              message: formatLockoutMessage(nextLockedUntil),
            });
          }

          throw new TRPCError({
            code: "UNAUTHORIZED",
            message: "Invalid credentials",
          });
        }

        if (verification.needsUpgrade) {
          await db.upgradeAdminPassword(cred.id, cred.passwordHash, await hashAdminPassword(input.password));
        }
        await db.clearAdminLoginFailures(username);
        clearFallbackAdminLoginFailures(username);

        const previousToken = readAdminToken(ctx.req);
        if (previousToken) adminSessions.delete(previousToken);
        cleanExpiredSessions();
        const token = crypto.randomBytes(32).toString("hex");
        adminSessions.set(token, {
          username: cred.username,
          createdAt: Date.now(),
        });
        await logAdminAuthAction(ctx, "admin.login_success", cred.username);
        ctx.res.cookie(ADMIN_COOKIE, token, { ...adminCookieOptions, maxAge: ADMIN_SESSION_TTL });
        return { success: true, username: cred.username };
      }),
    verify: publicProcedure.query(({ ctx }) => {
      const session = getAdminSessionByToken(readAdminToken(ctx.req));
      return { valid: Boolean(session), username: session?.username ?? null };
    }),
    logout: publicProcedure.mutation(async ({ ctx }) => {
      const token = readAdminToken(ctx.req);
      const session = getAdminSessionByToken(token);
      if (token) adminSessions.delete(token);
      ctx.res.clearCookie(ADMIN_COOKIE, adminCookieOptions);
      if (session) await logAdminAuthAction(ctx, "admin.logout", session.username);
      return { success: true };
    }),
    setup: adminProcedure
      .input(z.object({
        username: z.string().trim().min(3).max(100),
        password: z.string().min(12).max(1024),
        turnstileToken: turnstileTokenSchema,
      }))
      .mutation(async ({ input, ctx }) => {
        if (process.env.ADMIN_BOOTSTRAP_ENABLED !== "true") {
          throw new TRPCError({ code: "FORBIDDEN", message: "Admin setup is disabled" });
        }
        await verifyTurnstileToken(ctx, input.turnstileToken, "admin_setup");
        if (!await db.createInitialAdminCredential(input.username, await hashAdminPassword(input.password))) {
          throw new TRPCError({ code: "CONFLICT", message: "Admin credentials already configured" });
        }
        await logAdminAuthAction(ctx, "admin.setup", input.username);
        return { success: true };
      }),
    hasCredentials: publicProcedure.query(async ({ ctx }) => {
      const setupAvailable = ctx.user?.role === "admin" && process.env.ADMIN_BOOTSTRAP_ENABLED === "true";
      // Don't expose provisioning state to unauthenticated visitors.
      return { exists: setupAvailable ? await db.adminCredentialExists() : true };
    }),
  }),

  adminLogs: router({
    list: dashboardProcedure
      .input(
        z
          .object({ limit: z.number().int().min(1).max(200).optional() })
          .optional()
      )
      .query(async ({ input }) => {
        return db.getAdminActionLogs(input?.limit ?? 100);
      }),
  }),

  codexAutomation: router({
    status: dashboardProcedure.query(async () => {
      const [tokens, logs, enabledSetting, lastPublish, lastDraft] =
        await Promise.all([
          db.listCodexPublisherTokens(),
          db.getCodexPublisherLogs(50),
          db.getSetting("codexPublisherEnabled"),
          db.getLatestSuccessfulCodexPublisherAction("publish"),
          db.getLatestSuccessfulCodexPublisherAction("draft_create"),
        ]);
      const activeToken = tokens.find(token => token.active) ?? null;
      const lastApiUse = logs[0] ?? null;
      const lastPublicationDate = lastPublish?.timestamp ?? null;
      const nextEligiblePublishDate = lastPublicationDate
        ? new Date(lastPublicationDate.getTime() + 7 * 24 * 60 * 60 * 1000)
        : null;

      return {
        enabled:
          enabledSetting === undefined
            ? process.env.CODEX_PUBLISHER_ENABLED !== "false"
            : enabledSetting === "true",
        activeToken,
        tokens,
        logs,
        lastPublication: lastPublish,
        lastDraft,
        lastApiUse,
        nextEligiblePublishDate,
        scopes: CODEX_PUBLISHER_SCOPES,
      };
    }),
    regenerateToken: dashboardProcedure.mutation(async ({ ctx }) => {
      await db.revokeAllCodexPublisherTokens();
      const created = await createPublisherToken();
      await logAdminAction(ctx, {
        action: "codex_automation.regenerate_token",
        targetType: "codex_publisher_token",
        targetId: created.tokenId,
      });
      return {
        success: true,
        token: created.token,
        tokenId: created.tokenId,
      };
    }),
    revokeToken: dashboardProcedure
      .input(z.object({ tokenId: z.string().min(1) }))
      .mutation(async ({ input, ctx }) => {
        await db.revokeCodexPublisherToken(input.tokenId);
        await logAdminAction(ctx, {
          action: "codex_automation.revoke_token",
          targetType: "codex_publisher_token",
          targetId: input.tokenId,
        });
        return { success: true };
      }),
    setEnabled: dashboardProcedure
      .input(z.object({ enabled: z.boolean() }))
      .mutation(async ({ input, ctx }) => {
        await db.setSetting("codexPublisherEnabled", String(input.enabled));
        await logAdminAction(ctx, {
          action: "codex_automation.set_enabled",
          targetType: "site_setting",
          targetId: "codexPublisherEnabled",
          metadata: { enabled: input.enabled },
        });
        return { success: true, enabled: input.enabled };
      }),
  }),

  // ─── User Management ──────────────────────────────────────────────────────

  users: router({
    list: dashboardProcedure.query(async () => {
      return db.getAllUsers();
    }),
    updateRole: dashboardProcedure
      .input(
        z.object({
          userId: z.number(),
          role: z.enum(["user", "admin", "moderator"]),
        })
      )
      .mutation(async ({ input, ctx }) => {
        await db.updateUserRole(input.userId, input.role);
        await logAdminAction(ctx, {
          action: "users.update_role",
          targetType: "user",
          targetId: input.userId,
          metadata: { role: input.role },
        });
        return { success: true };
      }),
    getById: publicProcedure
      .input(z.object({ id: z.number() }))
      .query(async ({ input }) => {
        const user = await db.getUserById(input.id);
        if (!user)
          throw new TRPCError({ code: "NOT_FOUND", message: "User not found" });
        return {
          id: user.id,
          name: user.name,
          role: user.role,
          avatarUrl: user.avatarUrl,
          profileBio: user.profileBio,
          createdAt: user.createdAt,
        };
      }),
    profile: publicProcedure
      .input(z.object({ id: z.number() }))
      .query(async ({ input }) => {
        const profile = await db.getPublicUserProfile(input.id);
        if (!profile)
          throw new TRPCError({ code: "NOT_FOUND", message: "User not found" });
        return profile;
      }),
    mentionSearch: protectedProcedure
      .input(z.object({ query: z.string().max(64).optional() }).optional())
      .query(async ({ input }) => {
        return db.searchMentionableUsers(input?.query ?? "");
      }),
    uploadAvatar: protectedProcedure
      .input(z.object({ imageBase64: z.string().max(MAX_IMAGE_BASE64), mimeType: z.string().max(64) }))
      .mutation(async ({ input, ctx }) => {
        enforceUploadQuota(`avatar:${ctx.user.id}`, 10);
        const buffer = await safeImage(input.imageBase64, input.mimeType, 768);
        const { url } = await storagePut(`avatars/${ctx.user.id}-${crypto.randomUUID()}.webp`, buffer, "image/webp");
        await db.updateUserAvatar(ctx.user.id, url);
        return { success: true, avatarUrl: url };
      }),
    mute: dashboardProcedure
      .input(z.object({ userId: z.number() }))
      .mutation(async ({ input, ctx }) => {
        await db.muteUser(input.userId);
        await logAdminAction(ctx, {
          action: "users.mute",
          targetType: "user",
          targetId: input.userId,
        });
        return { success: true };
      }),
    unmute: dashboardProcedure
      .input(z.object({ userId: z.number() }))
      .mutation(async ({ input, ctx }) => {
        await db.unmuteUser(input.userId);
        await logAdminAction(ctx, {
          action: "users.unmute",
          targetType: "user",
          targetId: input.userId,
        });
        return { success: true };
      }),
    deleteArticlesByUser: dashboardProcedure
      .input(z.object({ userId: z.number() }))
      .mutation(async ({ input, ctx }) => {
        const deletedCount = await db.deleteArticlesByAuthor(input.userId);
        await logAdminAction(ctx, {
          action: "users.delete_articles",
          targetType: "user",
          targetId: input.userId,
          metadata: { deletedCount },
        });
        return { success: true, deletedCount };
      }),
    deleteCommentsByUser: dashboardProcedure
      .input(z.object({ userId: z.number() }))
      .mutation(async ({ input, ctx }) => {
        const deletedCount = await db.deleteCommentsByAuthor(input.userId);
        await logAdminAction(ctx, {
          action: "users.delete_comments",
          targetType: "user",
          targetId: input.userId,
          metadata: { deletedCount },
        });
        return { success: true, deletedCount };
      }),
    updateDisplayName: protectedProcedure
      .input(z.object({ displayName: z.string().min(1).max(100) }))
      .mutation(async ({ input, ctx }) => {
        await db.updateUserDisplayName(ctx.user.id, input.displayName);
        return { success: true };
      }),
    updateProfileBio: protectedProcedure
      .input(z.object({ profileBio: z.string().max(800) }))
      .mutation(async ({ input, ctx }) => {
        await db.updateUserProfileBio(ctx.user.id, input.profileBio.trim());
        return { success: true };
      }),
  }),

  // ─── RTSG News ────────────────────────────────────────────────────────────

  news: router({
    list: publicProcedure
      .input(
        z
          .object({
            limit: z.number().int().min(1).max(100).optional(),
            offset: z.number().int().nonnegative().max(100000).optional(),
            searchQuery: z.string().max(256).optional(),
            category: newsCategorySchema.optional(),
            includeUnpublished: z.boolean().optional(),
          })
          .optional()
      )
      .query(async ({ input, ctx }) => {
        const canSeeUnpublished =
          ctx.user?.role === "admin" ||
          validateAdminToken(
            readAdminToken(ctx.req)
          );
        const articles = await db.getNewsArticles({
          limit: input?.limit ?? 50,
          offset: input?.offset ?? 0,
          searchQuery: input?.searchQuery,
          category: input?.category,
          includeUnpublished: Boolean(input?.includeUnpublished && canSeeUnpublished),
        });
        return articles.map(article => publicNewsArticle(article));
      }),
    adminList: dashboardProcedure
      .input(z.object({ limit: z.number().int().min(1).max(100).default(100), offset: z.number().int().nonnegative().default(0) }).optional())
      .query(async ({ input }) => {
        const [articles, breakingId] = await Promise.all([
          db.getNewsArticles({ includeUnpublished: true, limit: input?.limit ?? 100, offset: input?.offset ?? 0 }),
          db.getBreakingNewsArticleId(),
        ]);
        return articles.map(article => ({ ...article, content: sanitizeNewsHtml(article.content), isBreaking: article.id === breakingId && article.status === "published" && article.isPublished }));
      }),
    getFeatured: publicProcedure.query(async () => {
      const article = await db.getFeaturedNewsArticle();
      return article ? publicNewsArticle(article) : null;
    }),
    getBreaking: publicProcedure.query(async () => {
      const article = await db.getBreakingNewsArticle();
      return article?.isPublished && article.status === "published" ? publicNewsArticle(article) : null;
    }),
    featureOptions: dashboardProcedure.query(async () => db.getNewsFeatureOptions()),
    getById: publicProcedure
      .input(
        z.object({
          id: z.number().int().positive(),
          includeUnpublished: z.boolean().optional(),
        })
      )
      .query(async ({ input, ctx }) => {
        const canSeeUnpublished =
          ctx.user?.role === "admin" ||
          validateAdminToken(
            readAdminToken(ctx.req)
          );
        const includeUnpublished = Boolean(input.includeUnpublished && canSeeUnpublished);
        const article = await db.getNewsArticleById(input.id, includeUnpublished);
        if (!article) return null;
        if (includeUnpublished) {
          const { viewCount: _privateViewCount, ...editorialFields } = article;
          return { ...editorialFields, content: sanitizeNewsHtml(editorialFields.content) };
        }
        return publicNewsArticle(article);
      }),
    recordView: publicProcedure
      .input(z.object({ id: z.number().int().positive() }))
      .mutation(async ({ input }) => {
        await db.incrementNewsArticleView(input.id);
        return { success: true };
      }),
    comments: router({
      list: publicProcedure
        .input(z.object({ articleId: z.number().int().positive(), offset: z.number().int().nonnegative().max(100000).default(0) }))
        .query(async ({ input }) => {
          const article = await db.getNewsArticleById(input.articleId);
          if (!article) throw new TRPCError({ code: "NOT_FOUND", message: "News article not found" });
          const rows = await db.getNewsComments(input.articleId, input.offset, 51);
          return { items: rows.slice(0, 50), nextOffset: rows.length > 50 ? input.offset + 50 : null };
        }),
      create: protectedProcedure
        .input(z.object({ articleId: z.number().int().positive(), content: z.string().trim().min(1).max(3000), turnstileToken: turnstileTokenSchema }))
        .mutation(async ({ input, ctx }) => {
          await verifyTurnstileToken(ctx, input.turnstileToken, "comment_create");
          if (await db.isUserMuted(ctx.user.id)) throw new TRPCError({ code: "FORBIDDEN", message: "Your account is muted and cannot post comments." });
          const article = await db.getNewsArticleById(input.articleId);
          if (!article) throw new TRPCError({ code: "NOT_FOUND", message: "News article not found" });
          await checkSpamAndAutoMute(ctx.user, "comment");
          const id = await db.createNewsComment(input.articleId, ctx.user.id, input.content);
          if (!id) throw new TRPCError({ code: "INTERNAL_SERVER_ERROR", message: "Unable to post comment." });
          return { success: true };
        }),
      delete: publicProcedure
        .input(z.object({ id: z.number().int().positive() }))
        .mutation(async ({ input, ctx }) => {
          const isStaff = ctx.user?.role === "admin" || ctx.user?.role === "moderator" ||
            validateAdminToken(readAdminToken(ctx.req));
          if (!ctx.user && !isStaff) throw new TRPCError({ code: "UNAUTHORIZED" });
          const comment = await db.getNewsCommentById(input.id);
          if (!comment) throw new TRPCError({ code: "NOT_FOUND", message: "Comment not found" });
          if (!isStaff && ctx.user?.id !== comment.authorId) throw new TRPCError({ code: "FORBIDDEN", message: "You can only delete your own comments." });
          await db.deleteNewsComment(input.id);
          if (isStaff) await logAdminAction(ctx, {
            action: "news.comments.delete", targetType: "news_comment", targetId: input.id,
            metadata: { articleId: comment.articleId, authorId: comment.authorId },
          });
          return { success: true };
        }),
    }),
    create: dashboardProcedure
      .input(
        z.object({
          title: z.string().min(1).max(256),
          subtitle: z.string().optional(),
          content: z.string().max(250000),
          excerpt: z.string().max(3000).optional(),
          coverImageUrl: z.string().max(2048).optional(),
          attributions: z.string().optional(),
          category: newsCategorySchema.optional(),
          tags: newsTagsSchema,
          status: newsStatusSchema.optional(),
          authorName: z.string().optional(),
          authorXUrl: z.string().optional(),
          isPublished: z.boolean().optional().default(true),
          isFeatured: z.boolean().optional().default(false),
          isBreaking: z.boolean().optional().default(false),
        })
      )
      .mutation(async ({ input, ctx }) => {
        const actor = getAdminActor(ctx);
        const status =
          input.status ?? (input.isPublished ? "published" : "draft");
        const articleId = await db.createNewsArticle({
          title: input.title,
          subtitle: input.subtitle?.trim() || null,
          content: sanitizeNewsHtml(input.content),
          excerpt: input.excerpt || null,
          coverImageUrl: input.coverImageUrl || null,
          attributions: input.attributions?.trim() || null,
          category: normalizeNewsCategory(input.category),
          tags: normalizeNewsTags(input.tags),
          status,
          authorId: actor.actorUserId ?? null,
          authorName: normalizeNewsAuthorName(input.authorName),
          authorXUrl: normalizeNewsAuthorXUrl(input.authorXUrl),
          isPublished: status === "published",
        });

        if (!articleId) throw new TRPCError({ code: "INTERNAL_SERVER_ERROR" });
        if (input.isFeatured && status === "published") {
          await db.setFeaturedNewsArticle(articleId);
        }
        if (input.isBreaking && status === "published") {
          await db.setBreakingNewsArticle(articleId);
        }
        const articleUrl = createNewsArticleUrl(
          ctx.req,
          articleId,
          input.title
        );

        await logAdminAction(ctx, {
          action: "news.create",
          targetType: "news_article",
          targetId: articleId,
          metadata: {
            title: input.title,
            category: normalizeNewsCategory(input.category),
            status,
            tags: normalizeNewsTags(input.tags),
            authorName: normalizeNewsAuthorName(input.authorName),
          },
        });

        return { success: true, articleId, articleUrl, status };
      }),
    update: dashboardProcedure
      .input(
        z.object({
          id: z.number().int().positive(),
          title: z.string().min(1).max(256),
          subtitle: z.string().optional(),
          content: z.string().max(250000),
          excerpt: z.string().max(3000).optional(),
          coverImageUrl: z.string().max(2048).optional(),
          attributions: z.string().optional(),
          category: newsCategorySchema.optional(),
          tags: newsTagsSchema,
          status: newsStatusSchema.optional(),
          authorName: z.string().optional(),
          authorXUrl: z.string().optional(),
          isPublished: z.boolean().optional().default(true),
        })
      )
      .mutation(async ({ input, ctx }) => {
        const article = await db.getNewsArticleById(input.id, true);
        if (!article)
          throw new TRPCError({
            code: "NOT_FOUND",
            message: "News article not found",
          });
        const status =
          input.status ?? (input.isPublished ? "published" : "draft");

        await db.updateNewsArticle(input.id, {
          title: input.title,
          subtitle: input.subtitle?.trim() || null,
          content: sanitizeNewsHtml(input.content),
          excerpt: input.excerpt || null,
          coverImageUrl: input.coverImageUrl || null,
          attributions: input.attributions?.trim() || null,
          category: normalizeNewsCategory(input.category),
          tags: normalizeNewsTags(input.tags),
          status,
          authorName: normalizeNewsAuthorName(input.authorName),
          authorXUrl: normalizeNewsAuthorXUrl(input.authorXUrl),
          isPublished: status === "published",
        });

        await logAdminAction(ctx, {
          action: "news.update",
          targetType: "news_article",
          targetId: input.id,
          metadata: {
            title: input.title,
            category: normalizeNewsCategory(input.category),
            status,
            tags: normalizeNewsTags(input.tags),
            authorName: normalizeNewsAuthorName(input.authorName),
          },
        });

        return {
          success: true,
          articleId: input.id,
          articleUrl: createNewsArticleUrl(ctx.req, input.id, input.title),
          status,
        };
      }),
    publishDraft: dashboardProcedure
      .input(z.object({ id: z.number().int().positive() }))
      .mutation(async ({ input, ctx }) => {
        const article = await db.getNewsArticleById(input.id, true);
        if (!article)
          throw new TRPCError({
            code: "NOT_FOUND",
            message: "News article not found",
          });

        await db.publishNewsArticle(input.id);
        await logAdminAction(ctx, {
          action: "news.publish_draft",
          targetType: "news_article",
          targetId: input.id,
          metadata: { title: article.title },
        });

        return {
          success: true,
          articleId: input.id,
          articleUrl: createNewsArticleUrl(ctx.req, input.id, article.title),
          status: "published" as const,
        };
      }),
    setFeatured: dashboardProcedure
      .input(z.object({ id: z.number().int().positive().nullable() }))
      .mutation(async ({ input, ctx }) => {
        if (input.id === null) {
          await db.setFeaturedNewsArticle(null);
          await logAdminAction(ctx, {
            action: "news.clear_featured",
            targetType: "news_article",
            metadata: { mode: "latest" },
          });
          return { success: true };
        }

        const article = await db.getNewsArticleById(input.id, true);
        if (!article)
          throw new TRPCError({
            code: "NOT_FOUND",
            message: "News article not found",
          });
        if (!article.isPublished || article.status !== "published")
          throw new TRPCError({
            code: "BAD_REQUEST",
            message: "Only published news articles can be featured",
          });

        await db.setFeaturedNewsArticle(input.id);
        await logAdminAction(ctx, {
          action: "news.set_featured",
          targetType: "news_article",
          targetId: input.id,
          metadata: { title: article.title },
        });

        return { success: true };
      }),
    setBreaking: dashboardProcedure
      .input(z.object({ id: z.number().int().positive().nullable() }))
      .mutation(async ({ input, ctx }) => {
        if (input.id === null) {
          await db.setBreakingNewsArticle(null);
          await logAdminAction(ctx, {
            action: "news.clear_breaking", targetType: "news_article",
            metadata: { mode: "latest" },
          });
          return { success: true };
        }
        const article = await db.getNewsArticleById(input.id, true);
        if (!article) throw new TRPCError({ code: "NOT_FOUND", message: "News article not found" });
        if (!article.isPublished || article.status !== "published") throw new TRPCError({
          code: "BAD_REQUEST", message: "Only published news articles can be selected as breaking",
        });
        await db.setBreakingNewsArticle(input.id);
        await logAdminAction(ctx, {
          action: "news.set_breaking", targetType: "news_article", targetId: input.id,
          metadata: { title: article.title },
        });
        return { success: true };
      }),
    delete: dashboardProcedure
      .input(z.object({ id: z.number().int().positive() }))
      .mutation(async ({ input, ctx }) => {
        const article = await db.getNewsArticleById(input.id, true);
        if (!article)
          throw new TRPCError({
            code: "NOT_FOUND",
            message: "News article not found",
          });

        await db.deleteNewsArticle(input.id);
        await logAdminAction(ctx, {
          action: "news.delete",
          targetType: "news_article",
          targetId: input.id,
          metadata: { title: article.title },
        });

        return { success: true };
      }),
  }),

  // ─── Articles ─────────────────────────────────────────────────────────────

  articles: router({
    list: publicProcedure
      .input(
        z
          .object({
            limit: z.number().int().min(1).max(100).optional(),
            offset: z.number().int().nonnegative().max(100000).optional(),
            searchQuery: z.string().max(256).optional(),
            sortBy: z.enum(["newest", "oldest", "mostViewed"]).optional(),
          })
          .optional()
      )
      .query(async ({ input }) => {
        return db.getArticles(
          input?.limit || 50,
          input?.offset || 0,
          input?.searchQuery,
          input?.sortBy || "newest"
        );
      }),
    getById: publicProcedure
      .input(z.object({ id: z.number() }))
      .query(async ({ input, ctx }) => {
        const article = await db.getArticleById(input.id);
        if (!article) return undefined;
        if (
          !article.isPublished &&
          (!ctx.user ||
            (ctx.user.id !== article.authorId && ctx.user.role !== "admin"))
        ) {
          throw new TRPCError({
            code: "FORBIDDEN",
            message: "This draft is not accessible",
          });
        }
        return { ...article, content: sanitizeNewsHtml(article.content), coverImageUrl: safeNewsUrl(article.coverImageUrl, true) ?? null };
      }),
    incrementView: publicProcedure
      .input(z.object({ id: z.number() }))
      .mutation(async ({ input }) => {
        await db.incrementViewCount(input.id);
        return { success: true };
      }),
    getByAuthor: publicProcedure
      .input(z.object({ authorId: z.number() }))
      .query(async ({ input }) => {
        return db.getArticlesByAuthor(input.authorId);
      }),
    create: protectedProcedure
      .input(
        z.object({
          title: z.string().min(1).max(256),
          content: z.string().min(1).max(250000),
          excerpt: z.string().max(3000).optional(),
          coverImageUrl: z.string().max(2048).optional(),
          isPublished: z.boolean().optional().default(false),
          turnstileToken: turnstileTokenSchema,
        })
      )
      .mutation(async ({ input, ctx }) => {
        await verifyTurnstileToken(ctx, input.turnstileToken, "article_create");

        const isMuted = await db.isUserMuted(ctx.user.id);
        if (isMuted) {
          throw new TRPCError({
            code: "FORBIDDEN",
            message: "Your account is muted and cannot create articles",
          });
        }

        await checkSpamAndAutoMute(ctx.user, "article");

        if (ctx.user.role !== "admin") {
          const currentArticleCount = await db.countArticlesByAuthor(
            ctx.user.id
          );
          if (currentArticleCount >= ARTICLE_LIMIT_PER_USER) {
            throw new TRPCError({
              code: "FORBIDDEN",
              message: `Article limit reached. Each user can create up to ${ARTICLE_LIMIT_PER_USER} articles.`,
            });
          }
        }

        const articleId = await db.createArticle(
          input.title,
          sanitizeNewsHtml(input.content),
          input.excerpt || null,
          safeNewsUrl(input.coverImageUrl, true) ?? null,
          ctx.user.id
        );
        if (!articleId) throw new TRPCError({ code: "INTERNAL_SERVER_ERROR" });
        if (input.isPublished) {
          await db.publishArticle(articleId);
        }
        return { success: true, articleId, isDraft: !input.isPublished };
      }),
    update: protectedProcedure
      .input(
        z.object({
          id: z.number(),
          title: z.string().min(1).max(256),
          content: z.string().min(1).max(250000),
          excerpt: z.string().max(3000).optional(),
          coverImageUrl: z.string().max(2048).optional(),
          turnstileToken: turnstileTokenSchema,
        })
      )
      .mutation(async ({ input, ctx }) => {
        await verifyTurnstileToken(ctx, input.turnstileToken, "article_update");

        if (await db.isUserMuted(ctx.user.id)) throw new TRPCError({ code: "FORBIDDEN", message: "Your account is muted." });
        const article = await db.getArticleById(input.id);
        if (!article) throw new TRPCError({ code: "NOT_FOUND" });
        if (article.authorId !== ctx.user.id && ctx.user.role !== "admin") {
          throw new TRPCError({ code: "FORBIDDEN" });
        }
        await db.updateArticle(
          input.id,
          input.title,
          sanitizeNewsHtml(input.content),
          input.excerpt || null,
          safeNewsUrl(input.coverImageUrl, true) ?? null
        );
        return { success: true };
      }),
    delete: publicProcedure
      .input(z.object({ id: z.number() }))
      .mutation(async ({ input, ctx }) => {
        const article = await db.getArticleById(input.id);
        if (!article) {
          throw new TRPCError({
            code: "NOT_FOUND",
            message: "Article not found",
          });
        }

        const authHeader = readAdminToken(ctx.req);
        const isDashboardAdmin = validateAdminToken(authHeader);
        const isOwner = ctx.user?.id === article.authorId;
        const isModerator =
          ctx.user?.role === "admin" || ctx.user?.role === "moderator";

        if (!isDashboardAdmin && !isOwner && !isModerator) {
          throw new TRPCError({
            code: "FORBIDDEN",
            message: "You can only delete your own articles",
          });
        }

        await db.deleteArticle(input.id);
        if (isDashboardAdmin || isModerator) {
          await logAdminAction(ctx, {
            action: "articles.delete",
            targetType: "article",
            targetId: input.id,
            metadata: { authorId: article.authorId, title: article.title },
          });
        }
        return { success: true };
      }),
    togglePin: modProcedure
      .input(z.object({ id: z.number(), isPinned: z.boolean() }))
      .mutation(async ({ input, ctx }) => {
        await db.togglePinArticle(input.id, input.isPinned);
        await logAdminAction(ctx, {
          action: "articles.toggle_pin",
          targetType: "article",
          targetId: input.id,
          metadata: { isPinned: input.isPinned },
        });
        return { success: true };
      }),
    toggleLock: modProcedure
      .input(z.object({ id: z.number(), isLocked: z.boolean() }))
      .mutation(async ({ input, ctx }) => {
        await db.toggleLockArticle(input.id, input.isLocked);
        await logAdminAction(ctx, {
          action: "articles.toggle_lock",
          targetType: "article",
          targetId: input.id,
          metadata: { isLocked: input.isLocked },
        });
        return { success: true };
      }),
    getUserDrafts: protectedProcedure.query(async ({ ctx }) => {
      return db.getUnifiedUserDrafts(ctx.user.id, ctx.user.role === "admin");
    }),
    publishDraft: protectedProcedure
      .input(z.object({ id: z.number() }))
      .mutation(async ({ input, ctx }) => {
        if (await db.isUserMuted(ctx.user.id)) throw new TRPCError({ code: "FORBIDDEN", message: "Your account is muted." });
        const article = await db.getArticleById(input.id);
        if (!article) throw new TRPCError({ code: "NOT_FOUND" });
        if (article.authorId !== ctx.user.id && ctx.user.role !== "admin") {
          throw new TRPCError({ code: "FORBIDDEN" });
        }
        await db.publishArticle(input.id);
        return { success: true };
      }),
  }),

  // ─── Comments ─────────────────────────────────────────────────────────────

  comments: router({
    listByArticle: publicProcedure
      .input(z.object({ articleId: z.number() }))
      .query(async ({ input }) => {
        const article = await db.getArticleById(input.articleId);
        if (!article?.isPublished) return [];
        return db.getCommentsByArticle(input.articleId);
      }),
    create: protectedProcedure
      .input(
        z.object({
          content: z.string().trim().min(1).max(3000),
          articleId: z.number(),
          turnstileToken: turnstileTokenSchema,
        })
      )
      .mutation(async ({ input, ctx }) => {
        await verifyTurnstileToken(ctx, input.turnstileToken, "comment_create");

        const isMuted = await db.isUserMuted(ctx.user.id);
        if (isMuted) {
          throw new TRPCError({
            code: "FORBIDDEN",
            message: "Your account is muted and cannot create comments",
          });
        }
        await checkSpamAndAutoMute(ctx.user, "comment");
        const article = await db.getArticleById(input.articleId);
        if (!article?.isPublished) {
          throw new TRPCError({
            code: "NOT_FOUND",
            message: "Article not found",
          });
        }
        if (article.isLocked) {
          throw new TRPCError({
            code: "FORBIDDEN",
            message: "Comments are locked on this article",
          });
        }

        const commentId = await db.createComment(
          input.content,
          input.articleId,
          ctx.user.id
        );
        if (commentId && article.authorId !== ctx.user.id) {
          await db.createArticleCommentNotification({
            userId: article.authorId,
            actorId: ctx.user.id,
            articleId: article.id,
            commentId,
          });
        }

        if (commentId) {
          const mentionedUsers = await db.findUsersByMentionHandles(
            extractMentionHandles(input.content)
          );
          const notifiedUserIds = new Set<number>([ctx.user.id]);
          if (article.authorId !== ctx.user.id) {
            notifiedUserIds.add(article.authorId);
          }

          await Promise.all(
            mentionedUsers
              .filter(mentionedUser => !notifiedUserIds.has(mentionedUser.id))
              .map(async mentionedUser => {
                notifiedUserIds.add(mentionedUser.id);
                await db.createArticleCommentNotification({
                  userId: mentionedUser.id,
                  actorId: ctx.user.id,
                  articleId: article.id,
                  commentId,
                  type: "comment_mention",
                });
              })
          );
        }
        return { success: true };
      }),
    delete: publicProcedure
      .input(z.object({ id: z.number() }))
      .mutation(async ({ input, ctx }) => {
        const comment = await db.getCommentById(input.id);
        if (!comment) {
          throw new TRPCError({
            code: "NOT_FOUND",
            message: "Comment not found",
          });
        }

        const authHeader = readAdminToken(ctx.req);
        const isDashboardAdmin = validateAdminToken(authHeader);
        const isOwner = ctx.user?.id === comment.authorId;
        const isStaff =
          ctx.user?.role === "admin" || ctx.user?.role === "moderator";

        if (!isDashboardAdmin && !isOwner && !isStaff) {
          throw new TRPCError({
            code: "FORBIDDEN",
            message: "You can only delete your own comments",
          });
        }

        await db.deleteComment(input.id);
        if (isDashboardAdmin || isStaff) {
          await logAdminAction(ctx, {
            action: "comments.delete",
            targetType: "comment",
            targetId: input.id,
            metadata: {
              articleId: comment.articleId,
              authorId: comment.authorId,
            },
          });
        }
        return { success: true };
      }),
  }),

  // ─── Notifications ───────────────────────────────────────────────────────

  notifications: router({
    list: protectedProcedure.query(async ({ ctx }) => {
      const [items, unreadCount] = await Promise.all([
        db.getNotificationsForUser(ctx.user.id),
        db.getUnreadNotificationCount(ctx.user.id),
      ]);

      return { items, unreadCount };
    }),
    unreadCount: protectedProcedure.query(async ({ ctx }) => {
      return { count: await db.getUnreadNotificationCount(ctx.user.id) };
    }),
    markRead: protectedProcedure
      .input(z.object({ id: z.number() }))
      .mutation(async ({ input, ctx }) => {
        await db.markNotificationRead(ctx.user.id, input.id);
        return { success: true };
      }),
    markAllRead: protectedProcedure.mutation(async ({ ctx }) => {
      await db.markAllNotificationsRead(ctx.user.id);
      return { success: true };
    }),
  }),

  // ─── Upload (for article images) ─────────────────────────────────────────

  upload: router({
    image: publicProcedure
      .input(z.object({
        imageBase64: z.string().max(MAX_IMAGE_BASE64),
        mimeType: z.string().max(64),
        filename: z.string().max(255).optional(),
        folder: z.enum(["articles", "news"]).optional().default("articles"),
      }))
      .mutation(async ({ input, ctx }) => {
        const dashboard = getAdminSessionByToken(readAdminToken(ctx.req));
        const isAdmin = ctx.user?.role === "admin" || Boolean(dashboard);
        if (!ctx.user && !dashboard) throw new TRPCError({ code: "UNAUTHORIZED" });
        if (input.folder === "news" && !isAdmin) throw new TRPCError({ code: "FORBIDDEN" });
        if (ctx.user && !isAdmin && await db.isUserMuted(ctx.user.id)) throw new TRPCError({ code: "FORBIDDEN" });
        const actor = dashboard ? `admin:${dashboard.username}` : `user:${ctx.user!.id}`;
        enforceUploadQuota(actor, isAdmin ? 100 : 30);
        const buffer = await safeImage(input.imageBase64, input.mimeType, 2400);
        const { url } = await storagePut(`${input.folder}/${crypto.randomUUID()}.webp`, buffer, "image/webp");
        return { success: true, url };
      }),
  }),

  // ─── Site Pages ────────────────────────────────────────────────────────

  pages: router({
    getBySlug: publicProcedure
      .input(z.object({ slug: z.string() }))
      .query(async ({ input }) => {
        return db.getPageBySlug(input.slug);
      }),
    update: dashboardProcedure
      .input(
        z.object({ slug: z.string(), title: z.string(), content: z.string() })
      )
      .mutation(async ({ input, ctx }) => {
        await db.updatePage(input.slug, input.title, input.content);
        await logAdminAction(ctx, {
          action: "pages.update",
          targetType: "page",
          targetId: input.slug,
          metadata: { title: input.title },
        });
        return { success: true };
      }),
    list: dashboardProcedure.query(async () => {
      return db.getAllPages();
    }),
  }),

  // ─── Contact Messages ─────────────────────────────────────────────────

  contact: router({
    submit: publicProcedure
      .input(
        z.object({
          name: z.string().trim().min(1).max(100),
          email: z.string().email().max(320),
          subject: z.string().min(1).max(200),
          message: z.string().min(1).max(10000),
          turnstileToken: turnstileTokenSchema,
        })
      )
      .mutation(async ({ input, ctx }) => {
        await verifyTurnstileToken(ctx, input.turnstileToken, "contact");

        await db.createContactMessage(
          input.name,
          input.email,
          input.subject,
          input.message
        );
        const email = await sendContactNotificationEmail(input);
        return { success: true, emailSent: true, emailId: email?.id ?? null };
      }),
    list: dashboardProcedure.query(async () => {
      return db.getContactMessages();
    }),
    markRead: dashboardProcedure
      .input(z.object({ id: z.number() }))
      .mutation(async ({ input, ctx }) => {
        await db.markMessageRead(input.id);
        await logAdminAction(ctx, {
          action: "contact.mark_read",
          targetType: "contact_message",
          targetId: input.id,
        });
        return { success: true };
      }),
    delete: dashboardProcedure
      .input(z.object({ id: z.number() }))
      .mutation(async ({ input, ctx }) => {
        await db.deleteContactMessage(input.id);
        await logAdminAction(ctx, {
          action: "contact.delete",
          targetType: "contact_message",
          targetId: input.id,
        });
        return { success: true };
      }),
  }),

  resend: router({
    sendHelloWorld: dashboardProcedure.mutation(async ({ ctx }) => {
      const data = await sendResendHelloWorldEmail();
      await logAdminAction(ctx, {
        action: "resend.send_hello_world",
        targetType: "email",
        targetId: data?.id ?? null,
      });
      return { success: true, id: data?.id ?? null };
    }),
  }),

  shop: router({
    listProducts: publicProcedure.query(async () => {
      return listShopProducts();
    }),
    getProduct: publicProcedure
      .input(z.object({ productId: z.string().min(1) }))
      .query(async ({ input }) => {
        const product = await getShopProduct(input.productId);

        if (!product) {
          throw new TRPCError({
            code: "NOT_FOUND",
            message: "Product not found",
          });
        }

        return product;
      }),
    getCheckoutStatus: publicProcedure
      .input(
        z.object({
          sessionId: z.string().max(255).regex(/^cs_[A-Za-z0-9_]+$/),
        })
      )
      .query(async ({ input }) => {
        try {
          return await getCheckoutReturnStatus({
            sessionId: input.sessionId,
            checkoutType: "shop",
          });
        } catch {
          throw new TRPCError({
            code: "NOT_FOUND",
            message: "Checkout session could not be verified.",
          });
        }
      }),
    updateProductCopy: dashboardProcedure
      .input(
        z.object({
          productId: z.string().min(1),
          description: z.string().max(3000),
          details: z.string().max(5000),
        })
      )
      .mutation(async ({ input, ctx }) => {
        const product = await updateShopProductCopy(input);
        await logAdminAction(ctx, {
          action: "shop.update_product_copy",
          targetType: "shop_product",
          targetId: input.productId,
        });
        return { success: true, product };
      }),
    createCheckoutSession: publicProcedure
      .input(
        z.object({
          productId: z.string().min(1),
          variantId: z.string().min(1),
          turnstileToken: turnstileTokenSchema,
        })
      )
      .mutation(async ({ input, ctx }) => {
        await verifyTurnstileToken(ctx, input.turnstileToken, "shop_checkout");

        try {
          return createShopCheckoutSession({
            productId: input.productId,
            variantId: input.variantId,
            origin: getRequestOrigin(ctx.req),
          });
        } catch (error) {
          throw new TRPCError({
            code: "INTERNAL_SERVER_ERROR",
            message:
              error instanceof Error
                ? error.message
                : "Unable to start checkout.",
          });
        }
      }),
  }),

  donations: router({
    getCheckoutStatus: publicProcedure
      .input(
        z.object({
          sessionId: z.string().max(255).regex(/^cs_[A-Za-z0-9_]+$/),
        })
      )
      .query(async ({ input }) => {
        try {
          return await getCheckoutReturnStatus({
            sessionId: input.sessionId,
            checkoutType: "donation",
          });
        } catch {
          throw new TRPCError({
            code: "NOT_FOUND",
            message: "Donation session could not be verified.",
          });
        }
      }),
    createCheckoutSession: publicProcedure
      .input(
        z.object({
          amountCents: z.number().int().min(100).max(1_000_000),
          isMonthly: z.boolean(),
          turnstileToken: turnstileTokenSchema,
        })
      )
      .mutation(async ({ input, ctx }) => {
        await verifyTurnstileToken(
          ctx,
          input.turnstileToken,
          "donation_checkout"
        );

        try {
          return createDonationCheckoutSession({
            amountCents: input.amountCents,
            isMonthly: input.isMonthly,
            origin: getRequestOrigin(ctx.req),
          });
        } catch (error) {
          throw new TRPCError({
            code: "INTERNAL_SERVER_ERROR",
            message:
              error instanceof Error
                ? error.message
                : "Unable to start donation checkout.",
          });
        }
      }),
  }),

  world: router({
    listProfiles: publicProcedure.query(async () => {
      return listEditableGlobeProfiles();
    }),
    updateProfile: dashboardProcedure
      .input(
        z.object({
          profileId: z.string().min(1),
          officialName: z.string().min(1).max(200),
          displayName: z.string().min(1).max(120),
          population: z.string().max(500),
          region: z.string().max(500),
          alliance: z.string().max(1000),
          militaryStrength: z.string().max(1200),
          rulingParty: z.string().max(1000),
          communistParty: z.string().max(500),
          communistPartyUrl: z.string().max(500),
          researchTitle: z.string().max(300),
          researchUrl: z.string().max(500),
          description: z.string().max(3000),
        })
      )
      .mutation(async ({ input, ctx }) => {
        const profile = GLOBE_PROFILES.find(
          item => item.id === input.profileId
        );

        if (!profile) {
          throw new TRPCError({
            code: "NOT_FOUND",
            message: "Country profile not found",
          });
        }

        await Promise.all(
          EDITABLE_GLOBE_PROFILE_FIELDS.map(field =>
            db.setSetting(
              getWorldProfileSettingKey(input.profileId, field),
              input[field]
            )
          )
        );

        const profiles = await listEditableGlobeProfiles();
        await logAdminAction(ctx, {
          action: "world.update_profile",
          targetType: "world_profile",
          targetId: input.profileId,
          metadata: {
            displayName: input.displayName,
            officialName: input.officialName,
          },
        });
        return {
          success: true,
          profile: profiles.find(item => item.id === input.profileId) ?? null,
        };
      }),
  }),

  // ─── Site Settings ──────────────────────────────────────────────────────

  settings: router({
    getConstructionMode: publicProcedure.query(async () => {
      const isUnderConstruction = await db.isUnderConstruction();
      return { isUnderConstruction };
    }),
    setConstructionMode: dashboardProcedure
      .input(z.object({ isUnderConstruction: z.boolean() }))
      .mutation(async ({ input, ctx }) => {
        await db.setSetting(
          "isUnderConstruction",
          input.isUnderConstruction ? "true" : "false"
        );
        await logAdminAction(ctx, {
          action: "settings.set_construction_mode",
          targetType: "setting",
          targetId: "isUnderConstruction",
          metadata: { isUnderConstruction: input.isUnderConstruction },
        });
        return { success: true };
      }),
    getFeaturedVideoUrl: publicProcedure.query(async () => {
      const url = await db.getSetting("featuredVideoUrl");
      return { url: url || null };
    }),
    setFeaturedVideoUrl: dashboardProcedure
      .input(
        z.object({
          url: z
            .string()
            .url()
            .includes("youtube")
            .or(z.string().url().includes("youtu.be"))
            .or(z.literal("")),
        })
      )
      .mutation(async ({ input, ctx }) => {
        await db.setSetting("featuredVideoUrl", input.url);
        await logAdminAction(ctx, {
          action: "settings.set_featured_video_url",
          targetType: "setting",
          targetId: "featuredVideoUrl",
          metadata: { url: input.url },
        });
        return { success: true };
      }),
    getHomepagePopup: publicProcedure.query(async () => {
      const [enabled, message] = await Promise.all([
        db.getSetting("homepagePopupEnabled"),
        db.getSetting("homepagePopupMessage"),
      ]);

      return {
        enabled: enabled === "true",
        message: message || "",
      };
    }),
    setHomepagePopup: dashboardProcedure
      .input(
        z.object({
          enabled: z.boolean(),
          message: z
            .string()
            .max(2000, "Popup message must be 2,000 characters or fewer"),
        })
      )
      .mutation(async ({ input, ctx }) => {
        await Promise.all([
          db.setSetting(
            "homepagePopupEnabled",
            input.enabled ? "true" : "false"
          ),
          db.setSetting("homepagePopupMessage", input.message),
        ]);

        await logAdminAction(ctx, {
          action: "settings.set_homepage_popup",
          targetType: "setting",
          targetId: "homepagePopup",
          metadata: {
            enabled: input.enabled,
            messageLength: input.message.length,
          },
        });
        return { success: true };
      }),
  }),

  // ─── YouTube Latest Video ─────────────────────────────────────────────────

  youtube: router({
    getLatestVideo: publicProcedure.query(async () => {
      return (await getRecentYouTubeVideos())[0] ?? null;
    }),
    getRecentVideos: publicProcedure.query(async () => {
      return getRecentYouTubeVideos();
    }),
  }),

  substack: router({
    getLatestPost: publicProcedure.query(async () => {
      return getLatestSubstackPost();
    }),
    getRecentPosts: publicProcedure.query(async () => {
      return getRecentSubstackPosts();
    }),
  }),

  pdfResources: router({
    list: publicProcedure.query(async () => {
      return db.getPdfResources();
    }),
    create: dashboardProcedure
      .input(
        z.object({
          title: z.string().min(1).max(256),
          pdfFile: z.string().max(42 * 1024 * 1024),
          filename: z.string().max(255),
        })
      )
      .mutation(async ({ input, ctx }) => {
        const buffer = decodeUpload(input.pdfFile, 30 * 1024 * 1024);

        // Validate PDF magic bytes (%PDF-)
        if (
          buffer.length < 5 ||
          buffer.slice(0, 5).toString("ascii") !== "%PDF-"
        ) {
          throw new TRPCError({
            code: "BAD_REQUEST",
            message: "File does not appear to be a valid PDF",
          });
        }

        // Sanitize filename: replace spaces and special chars with hyphens, keep alphanumeric/dots/hyphens
        const sanitized = input.filename
          .toLowerCase()
          .replace(/[^a-z0-9.\-_]/g, "-")
          .replace(/-+/g, "-")
          .replace(/^-|-$/g, "");
        const safeFilename = sanitized || "document.pdf";

        const key = `pdfs/${Date.now()}-${safeFilename}`;
        let url: string;
        try {
          const result = await storagePut(key, buffer, "application/pdf");
          url = result.url;
        } catch (err) {
          const msg =
            err instanceof Error ? err.message : "Unknown storage error";
          throw new TRPCError({
            code: "INTERNAL_SERVER_ERROR",
            message: `PDF upload failed: ${msg}`,
          });
        }
        await db.createPdfResource(input.title, url);
        await logAdminAction(ctx, {
          action: "pdf_resources.create",
          targetType: "pdf_resource",
          metadata: { title: input.title, filename: input.filename, url },
        });
        return { success: true };
      }),
    delete: dashboardProcedure
      .input(z.object({ id: z.number() }))
      .mutation(async ({ input, ctx }) => {
        await db.deletePdfResource(input.id);
        await logAdminAction(ctx, {
          action: "pdf_resources.delete",
          targetType: "pdf_resource",
          targetId: input.id,
        });
        return { success: true };
      }),
  }),
});

export type AppRouter = typeof appRouter;
