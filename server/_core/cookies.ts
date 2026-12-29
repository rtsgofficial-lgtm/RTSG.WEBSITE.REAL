import type { CookieOptions, Request } from "express";
import { ENV } from "./env";
import { COOKIE_NAME } from "@shared/const";

// A host-prefixed cookie cannot be set or shadowed by a sibling subdomain.
// Production root/news logins use the same accounts but separate sessions.
export const ACCOUNT_COOKIE_NAME = ENV.isProduction ? "__Host-rtsg-session-v2" : COOKIE_NAME;

function isSecureRequest(req: Request) {
  if (req.protocol === "https") return true;

  const forwardedProto = req.headers["x-forwarded-proto"];
  if (!forwardedProto) return false;

  const protoList = Array.isArray(forwardedProto)
    ? forwardedProto
    : forwardedProto.split(",");

  return protoList.some(proto => proto.trim().toLowerCase() === "https");
}

export function getSessionCookieOptions(
  req: Request
): Pick<CookieOptions, "httpOnly" | "path" | "sameSite" | "secure" | "domain"> {
  const secure = ENV.isProduction || isSecureRequest(req);
  return {
    domain: undefined,
    httpOnly: true,
    path: "/",
    sameSite: "lax",
    secure,
  };
}
