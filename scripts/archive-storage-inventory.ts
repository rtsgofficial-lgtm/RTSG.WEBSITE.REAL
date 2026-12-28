import "dotenv/config";
import { ListObjectsV2Command } from "@aws-sdk/client-s3";
import { inArray, isNull, lt, and, count } from "drizzle-orm";
import { archiveAttachments } from "../drizzle/schema";
import { privateStorage } from "../server/archive/storage";
import { database } from "../server/archive/access";

async function main() {
  const db = await database();
  const { client, bucket } = privateStorage();
  const olderThan = new Date(Date.now() - 7 * 86400000);
  const [unlinked] = await db.select({ count: count() }).from(archiveAttachments)
    .where(and(isNull(archiveAttachments.entryId), lt(archiveAttachments.createdAt, olderThan)));
  let token: string | undefined, objects = 0, orphaned = 0, olderOrphans = 0;
  try {
    do {
      const page = await client.send(new ListObjectsV2Command({ Bucket: bucket, Prefix: "archive/", ContinuationToken: token, MaxKeys: 500 }), { abortSignal: AbortSignal.timeout(20000) });
      const listed = (page.Contents || []).filter(o => !!o.Key);
      const keys = listed.map(o => o.Key!);
      const rows = keys.length ? await db.select({ key: archiveAttachments.objectKey }).from(archiveAttachments).where(inArray(archiveAttachments.objectKey, keys)) : [];
      const known = new Set(rows.map(f => f.key));
      objects += listed.length;
      for (const object of listed) if (!known.has(object.Key!)) {
        orphaned++;
        if (object.LastModified && object.LastModified < olderThan) olderOrphans++;
      }
      token = page.IsTruncated ? page.NextContinuationToken : undefined;
      if (page.IsTruncated && !token) throw new Error("Incomplete listing");
    } while (token);
    console.log(JSON.stringify({ objects, orphaned, olderOrphans, unlinkedOlderThanSevenDays: Number(unlinked.count), deleted: 0 }));
  } finally { client.destroy(); }
}
main().then(() => process.exit(0), () => {
  console.error("Archive inventory unavailable; check database and private storage configuration.");
  process.exit(1);
});
