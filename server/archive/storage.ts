import { ARCHIVE_UNDER_CONSTRUCTION } from "../../shared/archiveAvailability";
import {
  S3Client,
  PutObjectCommand,
  GetObjectCommand,
} from "@aws-sdk/client-s3";
import { randomUUID } from "node:crypto";
import express, { type Express } from "express";
import { eq } from "drizzle-orm";
import { sdk } from "../_core/sdk";
import { archiveAttachments, archiveEntries, archiveDirectories } from "../../drizzle/schema";
import {
  assertSameOrigin,
  audit,
  consumeAttempt,
  database,
  requireAccess,
  requireStaff,
} from "./access";

const types: Record<string, string> = {
  pdf: "application/pdf",
  png: "image/png",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  webp: "image/webp",
  txt: "text/plain",
  md: "text/plain",
  csv: "text/csv",
  docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  doc: "application/msword",
  xls: "application/vnd.ms-excel",
};
export function maxUploadBytes() {
  return (
    Math.min(Math.max(Number(process.env.ARCHIVE_MAX_UPLOAD_MB) || 25, 1), 50) *
    1024 *
    1024
  );
}
export function archiveStorageConfigured() {
  const bucket = process.env.ARCHIVE_R2_BUCKET_NAME;
  return !!(
    bucket &&
    process.env.R2_BUCKET_NAME &&
    bucket !== process.env.R2_BUCKET_NAME &&
    (process.env.ARCHIVE_R2_ACCOUNT_ID || process.env.R2_ACCOUNT_ID) &&
    process.env.ARCHIVE_R2_ACCESS_KEY_ID &&
    process.env.ARCHIVE_R2_SECRET_ACCESS_KEY
  );
}
export function privateStorage() {
  // Never use the public media credentials for protected files.
  if (!archiveStorageConfigured())
    throw new Error("Private archive storage is not configured");
  return {
    bucket: process.env.ARCHIVE_R2_BUCKET_NAME!,
    client: new S3Client({
      region: "auto",
      endpoint: `https://${process.env.ARCHIVE_R2_ACCOUNT_ID || process.env.R2_ACCOUNT_ID}.r2.cloudflarestorage.com`,
      credentials: {
        accessKeyId: process.env.ARCHIVE_R2_ACCESS_KEY_ID!,
        secretAccessKey: process.env.ARCHIVE_R2_SECRET_ACCESS_KEY!,
      },
      requestChecksumCalculation: "WHEN_REQUIRED",
      responseChecksumValidation: "WHEN_REQUIRED",
    }),
  };
}
export function safeFile(filename: string, bytes: Buffer) {
  const name = filename.replace(/[/\\\x00-\x1f\x7f]/g, "_").slice(-200);
  const ext = name.split(".").pop()?.toLowerCase() || "";
  const mime = types[ext];
  if (!name || !mime || !bytes.length || bytes.length > maxUploadBytes())
    throw new Error("Unsupported file type or file size");
  const hex = bytes.subarray(0, 12).toString("hex");
  if (
    (ext === "pdf" && !bytes.subarray(0, 5).equals(Buffer.from("%PDF-"))) ||
    (ext === "png" && !hex.startsWith("89504e470d0a1a0a")) ||
    (["jpg", "jpeg"].includes(ext) && !hex.startsWith("ffd8ff")) ||
    (ext === "webp" &&
      !(
        bytes.toString("ascii", 0, 4) === "RIFF" &&
        bytes.toString("ascii", 8, 12) === "WEBP"
      )) ||
    (["docx", "xlsx"].includes(ext) && !hex.startsWith("504b0304")) ||
    (["doc", "xls"].includes(ext) && !hex.startsWith("d0cf11e0a1b11ae1")) ||
    (["txt", "md", "csv"].includes(ext) && bytes.includes(0))
  )
    throw new Error("File content does not match its type");
  if (mime.startsWith("text/")) {
    try {
      const decoded = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
      if (/[\x00-\x08\x0B\x0C\x0E-\x1F]/.test(decoded))
        throw new Error("Invalid text");
    } catch {
      throw new Error("Text files must contain valid UTF-8 text");
    }
  }
  return { name, mime };
}
export function registerArchiveStorage(app: Express) {
  app.use(["/archive", "/api/archive"], (_req, res, next) => {
    res.set({
      "Cache-Control": "private, no-store",
      "X-Robots-Tag": "noindex, nofollow, noarchive",
      "X-Content-Type-Options": "nosniff",
    });
    next();
  });
  app.use("/api/archive", (_req, res, next) => {
    if (ARCHIVE_UNDER_CONSTRUCTION) {
      res.status(503).json({ error: "Archive under construction" });
      return;
    }
    next();
  });
  // Authorization happens before reading the upload body.
  app.post(
    "/api/archive/upload",
    async (req, res, next) => {
      try {
        assertSameOrigin(req);
        const user = requireStaff(await sdk.authenticateRequest(req));
        await consumeAttempt(`upload:${user.id}`, 60, 60 * 60_000);
        res.locals.archiveUserId = user.id;
        next();
      } catch {
        res.status(403).json({ error: "Archive operator access required" });
      }
    },
    express.raw({ type: "application/octet-stream", limit: maxUploadBytes(), inflate: false }),
    async (req, res) => {
      try {
        if (!Buffer.isBuffer(req.body)) {
          res
            .status(400)
            .json({ error: "Send a file as application/octet-stream" });
          return;
        }
        const { name, mime } = safeFile(
          decodeURIComponent(String(req.headers["x-filename"] || "")),
          req.body
        );
        const id = randomUUID();
        const key = `archive/${id}`;
        const { client, bucket } = privateStorage();
        await client.send(
          new PutObjectCommand({
            Bucket: bucket,
            Key: key,
            Body: req.body,
            ContentType: mime,
            CacheControl: "private, no-store",
          })
        );
        await (await database()).insert(archiveAttachments).values({
          id,
          uploadedBy: res.locals.archiveUserId,
          objectKey: key,
          filename: name,
          mime,
          bytes: req.body.length,
        });
        await audit(
          String(res.locals.archiveUserId),
          "attachment.uploaded",
          id
        );
        res.json({ id, filename: name });
      } catch {
        res.status(400).json({
          error:
            "Upload failed. Check file type, size, and private storage configuration.",
        });
      }
    }
  );
  app.get("/api/archive/files/:id", async (req, res) => {
    try {
      const user = await sdk.authenticateRequest(req);
      await requireAccess(user);
      const db = await database();
      const [file] = await db
        .select()
        .from(archiveAttachments)
        .where(eq(archiveAttachments.id, req.params.id));
      if (!file?.entryId) {
        res.sendStatus(404);
        return;
      }
      const [entry] = await db
        .select()
        .from(archiveEntries)
        .where(eq(archiveEntries.id, file.entryId));
      if (
        !entry ||
        (entry.archived && !["admin", "moderator"].includes(user.role))
      ) {
        res.sendStatus(404);
        return;
      }
      if (!["admin", "moderator"].includes(user.role)) {
        const [directory] = await db.select().from(archiveDirectories)
          .where(eq(archiveDirectories.id, entry.directoryId));
        const [parent] = directory?.parentId
          ? await db.select().from(archiveDirectories)
              .where(eq(archiveDirectories.id, directory.parentId))
          : [];
        if (!directory || directory.archived || !parent || parent.archived) {
          res.sendStatus(404);
          return;
        }
      }
      const { client, bucket } = privateStorage();
      const object = await client.send(
        new GetObjectCommand({ Bucket: bucket, Key: file.objectKey })
      );
      const preview =
        req.query.preview === "1" &&
        ["application/pdf", "image/png", "image/jpeg", "image/webp"].includes(
          file.mime
        );
      res.set({
        "Content-Type": file.mime,
        "Content-Disposition": `${preview ? "inline" : "attachment"}; filename*=UTF-8''${encodeURIComponent(file.filename)}`,
        "Content-Security-Policy":
          "sandbox; default-src 'none'; style-src 'unsafe-inline'",
      });
      if (object.ContentLength !== undefined)
        res.set("Content-Length", String(object.ContentLength));
      if (object.Body && "pipe" in object.Body) {
        const stream = object.Body as import("node:stream").Readable;
        stream.on("error", () => res.destroy());
        res.on("close", () => stream.destroy());
        stream.pipe(res);
      } else res.sendStatus(404);
    } catch {
      if (!res.headersSent) res.sendStatus(403);
    }
  });
}
