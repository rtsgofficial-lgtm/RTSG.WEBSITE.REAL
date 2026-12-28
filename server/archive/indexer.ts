import { execFile } from "node:child_process";
import { mkdtemp, writeFile, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { asc, eq, and, isNotNull } from "drizzle-orm";
import { GetObjectCommand } from "@aws-sdk/client-s3";
import { archiveAttachments, archiveEntries } from "../../drizzle/schema";
import { database } from "./access";
import { privateStorage } from "./storage";

const MAX_TEXT = 150_000;
function extract(
  command: string,
  args: string[],
  buffer?: Buffer,
  timeout = 15_000
): Promise<string> {
  return new Promise((resolve, reject) => {
    const child = execFile(
      command,
      args,
      { timeout, maxBuffer: 2 * 1024 * 1024, encoding: "utf8" },
      (error, stdout) =>
        error ? reject(error) : resolve(stdout.slice(0, MAX_TEXT))
    );
    child.stdin?.on("error", () => {});
    child.stdin?.end(buffer);
  });
}
const docxScript = `import io,sys,zipfile,xml.etree.ElementTree as ET
z=zipfile.ZipFile(io.BytesIO(sys.stdin.buffer.read()))
f=z.getinfo('word/document.xml')
if f.file_size>8*1024*1024: raise ValueError('Document too large')
r=ET.fromstring(z.read(f))
print(' '.join(t.text or '' for t in r.iter() if t.tag.endswith('}t'))[:150000])`;
// OCR is opt-in, bounded, and performed only on scans or raster images.
// A partial OCR status is explicit; never imply every page was transcribed.
const imageMimes = ["image/png", "image/jpeg", "image/webp"];
const docxMime = "application/vnd.openxmlformats-officedocument.wordprocessingml.document";
export async function extractAttachmentText(mime: string, buffer: Buffer) {
  try {
    if (mime.startsWith("text/")) return {
      text: buffer.toString("utf8").slice(0, MAX_TEXT),
      status: buffer.toString("utf8").trim() ? "indexed" : "not-indexed-empty",
    };
    let text = "";
    if (mime === docxMime) {
      text = await extract(process.env.ARCHIVE_PYTHON_BIN || "python3", ["-c", docxScript], buffer);
      return { text, status: text.trim() ? "indexed" : "not-indexed-empty" };
    }
    if (mime === "application/pdf") {
      text = await extract(process.env.ARCHIVE_PDFTOTEXT_BIN || "pdftotext", ["-", "-"], buffer);
      if (text.trim()) return { text, status: "indexed" };
    } else if (!imageMimes.includes(mime)) {
      return { text, status: "not-indexed" };
    }
    if (process.env.ARCHIVE_OCR_ENABLED !== "true") {
      return { text: "", status: "not-indexed-scanned" };
    }
    const dir = await mkdtemp(join(tmpdir(), "rtsg-archive-ocr-"));
    try {
      const languages = process.env.ARCHIVE_OCR_LANG || "eng";
      if (!/^[a-zA-Z0-9_+]+$/.test(languages)) throw new Error("Invalid OCR language");
      const tesseract = process.env.ARCHIVE_TESSERACT_BIN || "tesseract";
      if (mime === "application/pdf") {
        const maxPages = Math.max(1, Math.min(10, Math.floor(Number(process.env.ARCHIVE_OCR_MAX_PAGES) || 5)));
        const source = join(dir, "source.pdf");
        await writeFile(source, buffer, { mode: 0o600 });
        await extract(process.env.ARCHIVE_PDFTOPPM_BIN || "pdftoppm",
          ["-f", "1", "-l", String(maxPages), "-scale-to", "1800", "-png", source, join(dir, "page")], undefined, 20_000);
        const files = (await readdir(dir)).filter(f => /^page-\d+\.png$/.test(f)).sort((a,b) => a.localeCompare(b, undefined, { numeric: true }));
        const deadline = Date.now() + 30_000;
        const pages: string[] = [];
        for (const f of files) {
          const remaining = deadline - Date.now();
          if (remaining < 1000) break;
          try {
            pages.push(await extract(tesseract, [join(dir, f), "stdout", "-l", languages], undefined, Math.min(10_000, remaining)));
          } catch {
            break;
          }
        }
        text = pages.join("\n").slice(0, MAX_TEXT);
        return { text, status: text.trim() ? "indexed-ocr-partial" : "not-indexed-ocr-failed" };
      }
      const ext = mime === "image/jpeg" ? "jpg" : mime.split("/")[1];
      const source = join(dir, `source.${ext}`);
      await writeFile(source, buffer, { mode: 0o600 });
      text = await extract(tesseract, [source, "stdout", "-l", languages], undefined, 15_000);
      return { text, status: text.trim() ? "indexed-ocr" : "not-indexed-ocr-failed" };
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  } catch {
    return { text: "", status: "not-indexed-extraction-unavailable" };
  }
}
export async function indexOneAttachment() {
  const db = await database();
  return db.transaction(async tx => {
    const [file] = await tx
      .select()
      .from(archiveAttachments)
      .where(and(eq(archiveAttachments.indexStatus, "queued"), isNotNull(archiveAttachments.entryId)))
      .orderBy(asc(archiveAttachments.createdAt))
      .limit(1)
      .for("update", { skipLocked: true });
    if (!file) return false;
    let extractedText = "";
    let indexStatus = "not-indexed";
    try {
      if (file.mime.startsWith("text/") || file.mime === "application/pdf" || file.mime === docxMime || imageMimes.includes(file.mime)) {
        const { client, bucket } = privateStorage();
        const object = await client.send(
          new GetObjectCommand({ Bucket: bucket, Key: file.objectKey }),
          { abortSignal: AbortSignal.timeout(20_000) }
        );
        if (!object.Body || !object.ContentLength || object.ContentLength > 50 * 1024 * 1024 || object.ContentLength !== file.bytes)
          throw new Error("Unexpected attachment size");
        const buffer = Buffer.from(await object.Body.transformToByteArray());
        const result = await extractAttachmentText(file.mime, buffer);
        extractedText = result.text;
        indexStatus = result.status;
      }
    } catch {
      indexStatus = "not-indexed-extraction-unavailable";
    }
    await tx
      .update(archiveAttachments)
      .set({ extractedText, indexStatus })
      .where(eq(archiveAttachments.id, file.id));
    if (file.entryId) {
      const [entry] = await tx
        .select()
        .from(archiveEntries)
        .where(eq(archiveEntries.id, file.entryId))
        .for("update");
      if (entry) {
        const files = await tx
          .select()
          .from(archiveAttachments)
          .where(eq(archiveAttachments.entryId, entry.id));
        const text = [
          entry.title,
          entry.body,
          entry.description,
          entry.sourceAuthor,
          entry.publicationDate,
          entry.sourceUrl,
          entry.language,
          ...entry.tags,
          ...files.map(f => `${f.filename}\n${f.extractedText || ""}`),
        ].join("\n");
        await tx
          .update(archiveEntries)
          .set({ searchText: text, updatedAt: entry.updatedAt })
          .where(eq(archiveEntries.id, entry.id));
      }
    }
    return true;
  });
}
export function startArchiveIndexer() {
  if (process.env.ARCHIVE_INDEXER_ENABLED === "false") return;
  let busy = false;
  const run = async () => {
    if (busy || !process.env.DATABASE_URL) return;
    busy = true;
    try {
      for (let i = 0; i < 5; i++) if (!(await indexOneAttachment())) break;
    } catch {
      /* Database/storage may not be provisioned yet. Durable jobs remain queued. */
    } finally {
      busy = false;
    }
  };
  const timer = setInterval(run, 30_000);
  timer.unref();
}
