import { execFile } from "node:child_process";
import { asc, eq } from "drizzle-orm";
import { GetObjectCommand } from "@aws-sdk/client-s3";
import { archiveAttachments, archiveEntries } from "../../drizzle/schema";
import { database } from "./access";
import { privateStorage } from "./storage";

const MAX_TEXT = 150_000;
function extract(
  command: string,
  args: string[],
  buffer: Buffer
): Promise<string> {
  return new Promise((resolve, reject) => {
    const child = execFile(
      command,
      args,
      { timeout: 15_000, maxBuffer: 2 * 1024 * 1024, encoding: "utf8" },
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
export async function indexOneAttachment() {
  const db = await database();
  return db.transaction(async tx => {
    const [file] = await tx
      .select()
      .from(archiveAttachments)
      .where(eq(archiveAttachments.indexStatus, "queued"))
      .orderBy(asc(archiveAttachments.createdAt))
      .limit(1)
      .for("update", { skipLocked: true });
    if (!file) return false;
    let extractedText = "";
    let indexStatus = "not-indexed";
    try {
      if (
        [
          "text/plain",
          "text/csv",
          "application/pdf",
          "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
        ].includes(file.mime)
      ) {
        const { client, bucket } = privateStorage();
        const object = await client.send(
          new GetObjectCommand({ Bucket: bucket, Key: file.objectKey })
        );
        const buffer = Buffer.from(await object.Body!.transformToByteArray());
        if (file.mime.startsWith("text/"))
          extractedText = buffer.toString("utf8").slice(0, MAX_TEXT);
        else if (file.mime === "application/pdf")
          extractedText = await extract(
            process.env.ARCHIVE_PDFTOTEXT_BIN || "pdftotext",
            ["-", "-"],
            buffer
          );
        else
          extractedText = await extract(
            process.env.ARCHIVE_PYTHON_BIN || "python3",
            ["-c", docxScript],
            buffer
          );
        indexStatus = extractedText.trim() ? "indexed" : "not-indexed-scanned";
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
