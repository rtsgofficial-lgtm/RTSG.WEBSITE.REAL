import express, { type Express, type Request, type Response, type NextFunction } from "express";
import { ENV } from "./env";
import { sdk } from "./sdk";
import { ACCOUNT_COOKIE_NAME } from "./cookies";
import { parse } from "cookie";
import { ADMIN_COOKIE } from "./adminSecurity";

export function isTrustedWebOrigin(origin: string) {
  const allowed = new Set(["https://rtsg.org", "https://www.rtsg.org", "https://news.rtsg.org"]);
  try { allowed.add(new URL(ENV.siteUrl).origin); } catch { /* Invalid config is not trusted. */ }
  return allowed.has(origin) || (!ENV.isProduction && /^http:\/\/(localhost|127\.0\.0\.1|\[::1\]):\d+$/.test(origin));
}

export function isTrustedRpcMutation(req: Pick<Request, "headers">) {
  const { origin, cookie, "sec-fetch-site": fetchSite } = req.headers;
  if (fetchSite === "cross-site") return false;
  if (origin !== undefined) return typeof origin === "string" && isTrustedWebOrigin(origin);
  // Non-browser integrations without cookies are permitted. A browser request
  // carrying credentials must otherwise prove it originated on the same site.
  const cookies = parse(cookie || "");
  return !(cookies[ACCOUNT_COOKIE_NAME] || cookies[ADMIN_COOKIE]) || fetchSite === "same-origin";
}

export function installSecurityHeaders(app: Express) {
  app.disable("x-powered-by");
  app.use((_req, res, next) => {
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("X-Frame-Options", "SAMEORIGIN");
    res.setHeader("Referrer-Policy", "strict-origin-when-cross-origin");
    res.setHeader("Permissions-Policy", "camera=(), microphone=(), geolocation=()");
    // Restrict dangerous embedding and base rewriting without breaking existing
    // video, Turnstile, editor or payment flows. A full script CSP needs staging.
    res.setHeader("Content-Security-Policy", "object-src 'none'; base-uri 'self'; frame-ancestors 'self'");
    if (ENV.isProduction) res.setHeader("Strict-Transport-Security", "max-age=31536000");
    next();
  });
}

const jsonDefault = express.json({ limit: "1mb", inflate: false });
const jsonImage = express.json({ limit: "12mb", inflate: false });
const jsonPdf = express.json({ limit: "42mb", inflate: false });

// Route-aware body limits. Large requests require an authenticated principal
// before buffering the payload, and only single-operation upload requests can
// use the larger limit.
export function createRpcGuard(isDashboardAuthenticated: (req: Request) => boolean) {
  return async (req: Request, res: Response, next: NextFunction) => {
    res.setHeader("Cache-Control", "private, no-store");
    res.setHeader("X-Robots-Tag", "noindex, nofollow");
    res.setHeader("Referrer-Policy", "no-referrer");
    const operations = req.path.replace(/^\//, "").split(",");
    if (operations.length > 30) return res.status(400).json({ error: "Too many operations" });
    if (req.method !== "POST") return next();
    if (!isTrustedRpcMutation(req)) return res.status(403).json({ error: "Cross-origin request denied" });
    if (!req.is("application/json")) return res.status(415).json({ error: "JSON request required" });
    if (operations.some(op => ["users.uploadAvatar", "upload.image", "pdfResources.create"].includes(op))) {
      if (operations.length !== 1) return res.status(400).json({ error: "Upload must be a separate request" });
      const dashboard = isDashboardAuthenticated(req);
      const user = dashboard ? null : await sdk.authenticateRequest(req).catch(() => null);
      if (!dashboard && !user) return res.status(401).json({ error: "Sign in to upload" });
      if (operations[0] === "pdfResources.create") {
        if (!dashboard && user?.role !== "admin") return res.status(403).json({ error: "Admin access required" });
        return jsonPdf(req, res, next);
      }
      return jsonImage(req, res, next);
    }
    return jsonDefault(req, res, next);
  };
}

export function installCodexBodyLimits(app: Express) {
  app.use("/api/codex", (req, res, next) => {
    res.setHeader("Cache-Control", "private, no-store");
    if (req.method !== "POST") return next();
    if (!req.is("application/json")) return res.status(415).json({ error: "JSON request required" });
    if (req.path === "/images") return next(); // publisher scope validated before parsing in the route
    return jsonDefault(req, res, next);
  });
}
