import sharp from "sharp";
import { TRPCError } from "@trpc/server";

const MAX_IMAGE_BYTES = 8 * 1024 * 1024;
export const MAX_IMAGE_BASE64 = Math.ceil(MAX_IMAGE_BYTES / 3) * 4;
const rasterFormats = new Map([
  ["image/jpeg", "jpeg"], ["image/jpg", "jpeg"], ["image/png", "png"],
  ["image/webp", "webp"], ["image/gif", "gif"],
]);

export function decodeUpload(base64: string, maxBytes: number) {
  if (!base64 || base64.length > Math.ceil(maxBytes / 3) * 4 ||
      base64.length % 4 !== 0 || !/^[A-Za-z0-9+/]+={0,2}$/.test(base64)) {
    throw new TRPCError({ code: "BAD_REQUEST", message: "Invalid or oversized file upload" });
  }
  const buffer = Buffer.from(base64, "base64");
  if (!buffer.length || buffer.length > maxBytes) {
    throw new TRPCError({ code: "BAD_REQUEST", message: "Invalid or oversized file upload" });
  }
  return buffer;
}

// Check signatures before invoking any image decoder, especially the SVG decoder.
export function sniffRaster(data: Buffer) {
  if (data.length < 12) return undefined;
  if (data[0] === 0xff && data[1] === 0xd8 && data[2] === 0xff) return "jpeg";
  if (data.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))) return "png";
  if (data.toString("ascii", 0, 4) === "RIFF" && data.toString("ascii", 8, 12) === "WEBP") return "webp";
  if (/^GIF8[79]a$/.test(data.toString("ascii", 0, 6))) return "gif";
}

export async function safeImage(base64: string, mime: string, maxDimension: number) {
  const buffer = decodeUpload(base64, MAX_IMAGE_BYTES);
  const expected = rasterFormats.get(mime.toLowerCase());
  if (!expected || sniffRaster(buffer) !== expected) {
    throw new TRPCError({ code: "BAD_REQUEST", message: "Upload a valid JPEG, PNG, WebP, or GIF image" });
  }
  try {
    const pipeline = sharp(buffer, { limitInputPixels: 24_000_000, failOn: "error", animated: false });
    const metadata = await pipeline.metadata();
    if (metadata.format !== expected || !metadata.width || !metadata.height) throw new Error("Invalid image");
    return await pipeline.rotate().resize({ width: maxDimension, height: maxDimension, fit: "inside", withoutEnlargement: true })
      .webp({ quality: 85 }).toBuffer();
  } catch {
    throw new TRPCError({ code: "BAD_REQUEST", message: "Image is invalid or exceeds the allowed dimensions" });
  }
}

const quotas = new Map<string, { count: number; expires: number }>();
export function enforceUploadQuota(actor: string, max: number) {
  const now = Date.now();
  for (const [key, value] of Array.from(quotas.entries())) if (value.expires <= now) quotas.delete(key);
  const quota = quotas.get(actor) ?? { count: 0, expires: now + 60 * 60 * 1000 };
  if (quota.count >= max || (!quotas.has(actor) && quotas.size >= 10000)) {
    throw new TRPCError({ code: "TOO_MANY_REQUESTS", message: "Too many uploads. Try again later." });
  }
  quota.count++;
  quotas.set(actor, quota);
}
