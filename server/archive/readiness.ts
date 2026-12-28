import { execFile } from "node:child_process";
import { ARCHIVE_UNDER_CONSTRUCTION } from "../../shared/archiveAvailability";
import { archiveStorageConfigured, privateStorage } from "./storage";
import { PutObjectCommand, GetObjectCommand, DeleteObjectCommand } from "@aws-sdk/client-s3";
import { randomUUID } from "node:crypto";
import Stripe from "stripe";
import { ENV } from "../_core/env";

function installed(binary: string, args: string[]) {
  return new Promise<boolean>(resolve => {
    execFile(binary, args, { timeout: 3000, maxBuffer: 64 * 1024 }, error => resolve(!error));
  });
}
export async function archiveReadiness() {
  const [pdf, python, raster, ocr] = await Promise.all([
    installed(process.env.ARCHIVE_PDFTOTEXT_BIN || "pdftotext", ["-v"]),
    installed(process.env.ARCHIVE_PYTHON_BIN || "python3", ["--version"]),
    installed(process.env.ARCHIVE_PDFTOPPM_BIN || "pdftoppm", ["-v"]),
    installed(process.env.ARCHIVE_TESSERACT_BIN || "tesseract", ["--version"]),
  ]);
  return {
    publicLocked: ARCHIVE_UNDER_CONSTRUCTION,
    storageConfigured: archiveStorageConfigured(),
    billingConfigured: !!(ENV.stripeSecretKey && ENV.stripeWebhookSecret && process.env.ARCHIVE_STRIPE_PRICE_ID),
    pdf, python, raster, ocr,
    ocrEnabled: process.env.ARCHIVE_OCR_ENABLED === "true",
    workerEnabled: !ARCHIVE_UNDER_CONSTRUCTION && process.env.ARCHIVE_INDEXER_ENABLED !== "false",
  };
}


// A tiny disposable probe, not a user upload. Never returns keys or credentials.
export async function probeArchiveStorage() {
  const { client, bucket } = privateStorage();
  const key = `archive-probe/${randomUUID()}`;
  const payload = Buffer.from("RTSG private storage readiness probe");
  let uploaded = false;
  let signedRead = false, anonymousBlocked = false, cleanup = false;
  try {
    await client.send(new PutObjectCommand({ Bucket: bucket, Key: key, Body: payload, ContentType: "text/plain", CacheControl: "private, no-store" }), { abortSignal: AbortSignal.timeout(10_000) });
    uploaded = true;
    const object = await client.send(new GetObjectCommand({ Bucket: bucket, Key: key }), { abortSignal: AbortSignal.timeout(10_000) });
    signedRead = !!object.Body && Buffer.from(await object.Body.transformToByteArray()).equals(payload);
    const account = process.env.ARCHIVE_R2_ACCOUNT_ID || process.env.R2_ACCOUNT_ID;
    const response = await fetch(`https://${account}.r2.cloudflarestorage.com/${encodeURIComponent(bucket)}/${key}`, {
      signal: AbortSignal.timeout(10_000), redirect: "error", cache: "no-store",
    });
    anonymousBlocked = [401, 403, 404].includes(response.status);
    await response.body?.cancel();
  } catch {
    // Report explicit operation results, never secret-bearing SDK errors.
  } finally {
    if (uploaded) {
      try {
        await client.send(new DeleteObjectCommand({ Bucket: bucket, Key: key }), { abortSignal: AbortSignal.timeout(10_000) });
        cleanup = true;
      } catch { /* report failed cleanup */ }
    }
    client.destroy();
  }
  return { uploaded, signedRead, anonymousBlocked, cleanup };
}
export async function probeArchiveBilling() {
  if (!ENV.stripeSecretKey || !process.env.ARCHIVE_STRIPE_PRICE_ID)
    return { valid: false, mode: "unknown" } as const;
  try {
    const stripe = new Stripe(ENV.stripeSecretKey, { timeout: 8000, maxNetworkRetries: 0 });
    const price = await stripe.prices.retrieve(process.env.ARCHIVE_STRIPE_PRICE_ID);
    return {
      valid: price.active && price.currency === "usd" && price.unit_amount === 500 &&
        price.recurring?.interval === "month" && price.recurring.interval_count === 1,
      mode: price.livemode ? "live" : "test",
    };
  } catch {
    return { valid: false, mode: "unknown" } as const;
  }
}
