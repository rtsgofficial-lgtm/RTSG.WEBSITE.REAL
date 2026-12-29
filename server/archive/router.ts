import {
  and,
  asc,
  desc,
  eq,
  gte,
  getTableColumns,
  inArray,
  isNotNull,
  isNull,
  ne,
  like,
  or,
  sql,
  type SQL,
} from "drizzle-orm";
import { TRPCError } from "@trpc/server";
import { ARCHIVE_UNDER_CONSTRUCTION } from "../../shared/archiveAvailability";
import { z } from "zod";
import { randomUUID } from "node:crypto";
import { router, publicProcedure } from "../_core/trpc";
import {
  archiveAttachments,
  archiveAudit,
  archiveCopyRequests,
  archiveDirectories,
  archiveEntries,
  archiveGrants,
  archiveRateLimits,
  users,
} from "../../drizzle/schema";
import {
  accessStatus,
  assertSameOrigin,
  database,
  getCodePolicy,
  isStaff,
  redeemCode,
  requireAccess,
  requireStaff,
  updatePolicy,
} from "./access";
import { createArchiveCheckout, createArchivePortal } from "./billing";
import { archiveReadiness, probeArchiveStorage, probeArchiveBilling } from "./readiness";

const { searchText: _searchColumn, ...entryColumns } =
  getTableColumns(archiveEntries);
const id = z.number().int().positive();
const directoryId = z.string().min(1).max(80);
// The same directory visibility rule is enforced for entry retrieval and requests.
const activeDirectory = sql`EXISTS (SELECT 1 FROM archive_directories d JOIN archive_directories p ON p.id=d.parentId WHERE d.id=${archiveEntries.directoryId} AND d.archived=false AND p.archived=false)`;
// Internal limits only. Calendar days are UTC, independent of the reader's device clock.
const COPY_REQUESTS_PER_DAY = 30;
const copyRequestAccountKey = (userId: number) => `copy-request:account:${userId}`;
const copyRequestEntryKey = (userId: number, entryId: number) => `copy-request:entry:${userId}:${entryId}`;
function copyRequestDay(now = new Date()) {
  const start = new Date(now);
  start.setUTCHours(0, 0, 0, 0);
  const end = new Date(start);
  end.setUTCDate(end.getUTCDate() + 1);
  return { start, end };
}
const entryFields = z.object({
  directoryId,
  title: z.string().max(300).default(""),
  body: z.string().max(60_000).default(""),
  sourceAuthor: z.string().max(300).default(""),
  publicationDate: z.string().max(40).default(""),
  sourceUrl: z
    .union([
      z
        .url()
        .max(2048)
        .refine(url => /^https?:\/\//i.test(url)),
      z.literal(""),
    ])
    .default(""),
  description: z.string().max(10_000).default(""),
  language: z.string().max(80).default(""),
  tags: z.array(z.string().trim().min(1).max(48)).max(20).default([]),
  attachmentIds: z.array(z.string().uuid()).max(10).default([]),
});
export function searchQuery(query: string) {
  // Preserve quoted phrases and AND multiple keywords; never pass user Boolean operators through.
  return (query.match(/"[^"\n]+"|[^\s"]+/g) || [])
    .map(token => {
      const clean = token
        .replace(new RegExp("[^\\p{L}\\p{N}\\s]", "gu"), " ")
        .trim();
      if (!clean) return "";
      return token.startsWith('"')
        ? `+"${clean}"`
        : clean
            .split(/\s+/)
            .map(word => `+${word}*`)
            .join(" ");
    })
    .filter(Boolean)
    .join(" ");
}
function entrySearchText(
  input: z.infer<typeof entryFields>,
  files: { filename: string; extractedText: string | null }[]
) {
  return [
    input.title,
    input.body,
    input.description,
    input.sourceAuthor,
    input.publicationDate,
    input.language,
    input.sourceUrl,
    ...input.tags,
    ...files.map(f => `${f.filename}\n${f.extractedText || ""}`),
  ].join("\n");
}
const privateProcedure = publicProcedure.use(async ({ ctx, next, type }) => {
  ctx.res.setHeader("Cache-Control", "private, no-store");
  if (type === "mutation") assertSameOrigin(ctx.req);
  return next({ ctx });
});
// Only the existing customer billing portal stays reachable while paused.
const availableProcedure = privateProcedure.use(({ ctx, next }) => {
  if (ARCHIVE_UNDER_CONSTRUCTION) {
    throw new TRPCError({ code: "SERVICE_UNAVAILABLE", message: "Archive under construction" });
  }
  return next({ ctx });
});
const reader = availableProcedure.use(async ({ ctx, next }) => {
  await requireAccess(ctx.user);
  return next({ ctx: { ...ctx, user: ctx.user! } });
});
const operator = reader.use(({ ctx, next }) => {
  requireStaff(ctx.user);
  return next({ ctx });
});

export function createArchiveRouter(
  dashboardProcedure: typeof publicProcedure
) {
  const admin = dashboardProcedure.use(({ ctx, next, type }) => {
    ctx.res.setHeader("Cache-Control", "private, no-store");
    // Administrative preparation remains available while public routes are locked.
    if (type === "mutation") assertSameOrigin(ctx.req);
    return next({ ctx });
  });
  return router({
    status: availableProcedure.query(({ ctx }) => accessStatus(ctx.user)),
    redeem: availableProcedure
      .input(z.object({ code: z.string().min(1).max(256) }))
      .mutation(async ({ ctx, input }) => {
        if (!ctx.user)
          throw new TRPCError({
            code: "UNAUTHORIZED",
            message: "Log in before entering an authorization code",
          });
        await redeemCode(
          ctx.user.id,
          input.code,
          ctx.req.socket?.remoteAddress || "unknown"
        );
        return { success: true };
      }),
    checkout: availableProcedure.mutation(async ({ ctx }) => {
      if (!ctx.user)
        throw new TRPCError({
          code: "UNAUTHORIZED",
          message: "Log in before subscribing",
        });
      return createArchiveCheckout(ctx.user);
    }),
    portal: privateProcedure.mutation(async ({ ctx }) => {
      if (!ctx.user) throw new TRPCError({ code: "UNAUTHORIZED" });
      const session = await createArchivePortal(ctx.user.id);
      return { url: session.url };
    }),
    readiness: admin.query(() => archiveReadiness()),
    verifyStorage: admin.mutation(async () => {
      try { return await probeArchiveStorage(); }
      catch { throw new TRPCError({ code: "SERVICE_UNAVAILABLE", message: "Archive storage is not configured" }); }
    }),
    verifyBilling: admin.mutation(() => probeArchiveBilling()),
    indexQueue: admin.query(async () => {
      const db = await database();
      const counts = await db.select({
        status: archiveAttachments.indexStatus,
        count: sql<number>`COUNT(*)`,
      }).from(archiveAttachments)
        .where(isNotNull(archiveAttachments.entryId))
        .groupBy(archiveAttachments.indexStatus);
      const files = await db.select({
        id: archiveAttachments.id,
        filename: archiveAttachments.filename,
        status: archiveAttachments.indexStatus,
        entryId: archiveAttachments.entryId,
      }).from(archiveAttachments)
        .where(and(isNotNull(archiveAttachments.entryId), ne(archiveAttachments.indexStatus, "indexed")))
        .orderBy(desc(archiveAttachments.createdAt)).limit(50);
      return { counts: counts.map(c => ({ ...c, count: Number(c.count) })), files };
    }),
    retryIndex: admin.input(z.object({ id: z.string().uuid() })).mutation(async ({ ctx, input }) => {
      const db = await database();
      await db.transaction(async tx => {
        const [file] = await tx.select().from(archiveAttachments)
          .where(eq(archiveAttachments.id, input.id)).for("update");
        if (!file?.entryId || !file.indexStatus.startsWith("not-indexed"))
          throw new TRPCError({ code: "BAD_REQUEST", message: "Only attached, failed or unindexed files may be retried" });
        await tx.update(archiveAttachments).set({ indexStatus: "queued" })
          .where(eq(archiveAttachments.id, input.id));
        await tx.insert(archiveAudit).values({
          actor: ctx.user ? String(ctx.user.id) : "dashboard-admin",
          action: "attachment.requeued", target: input.id,
        });
      });
      return { success: true };
    }),
    policy: admin.query(async () => {
      const policy = await getCodePolicy();
      return { enabled: policy.enabled, configured: !!policy.hash };
    }),
    setPolicy: admin
      .input(
        z.object({
          enabled: z.boolean(),
          newCode: z.string().min(8).max(256).optional(),
        })
      )
      .mutation(async ({ ctx, input }) => {
        await updatePolicy(
          ctx.user ? String(ctx.user.id) : "dashboard-admin",
          input.enabled,
          input.newCode
        );
        return { success: true };
      }),
    grants: admin
      .input(z.object({ page: z.number().int().min(0).default(0) }))
      .query(async ({ input }) =>
        (await database())
          .select({
            userId: archiveGrants.userId,
            revoked: archiveGrants.revoked,
            name: users.name,
            email: users.email,
          })
          .from(archiveGrants)
          .innerJoin(users, eq(users.id, archiveGrants.userId))
          .orderBy(desc(archiveGrants.createdAt))
          .limit(50)
          .offset(input.page * 50)
      ),
    setGrant: admin
      .input(z.object({ userId: id, revoked: z.boolean() }))
      .mutation(async ({ input, ctx }) => {
        const db = await database();
        await db.transaction(async tx => {
          await tx
            .update(archiveGrants)
            .set({ revoked: input.revoked })
            .where(eq(archiveGrants.userId, input.userId));
          await tx.insert(archiveAudit).values({
            actor: ctx.user ? String(ctx.user.id) : "dashboard-admin",
            action: input.revoked ? "grant.revoked" : "grant.restored",
            target: String(input.userId),
          });
        });
        return { success: true };
      }),
    audit: admin
      .input(z.object({ page: z.number().int().min(0).default(0) }))
      .query(async ({ input }) =>
        (await database())
          .select()
          .from(archiveAudit)
          .orderBy(desc(archiveAudit.id))
          .limit(50)
          .offset(input.page * 50)
      ),
    directories: reader.query(async ({ ctx }) => {
      const db = await database();
      return db
        .select()
        .from(archiveDirectories)
        .where(
          isStaff(ctx.user) ? undefined : and(
            eq(archiveDirectories.archived, false),
            sql`(${archiveDirectories.parentId} IS NULL OR EXISTS (SELECT 1 FROM archive_directories p WHERE p.id = ${archiveDirectories.parentId} AND p.archived = false))`
          )
        )
        .orderBy(asc(archiveDirectories.position), asc(archiveDirectories.id));
    }),
    saveDirectory: admin
      .input(
        z.object({
          id: directoryId.optional(),
          parentId: directoryId.nullable(),
          name: z.string().trim().min(1).max(160),
          position: z.number().int().min(0).max(100_000),
          archived: z.boolean(),
        })
      )
      .mutation(async ({ ctx, input }) => {
        const db = await database();
        const directoryKey = input.id || randomUUID();
        await db.transaction(async tx => {
          const [existing] = await tx
            .select()
            .from(archiveDirectories)
            .where(eq(archiveDirectories.id, directoryKey));
          if (existing && existing.parentId !== input.parentId)
            throw new TRPCError({
              code: "BAD_REQUEST",
              message: "A directory's parent cannot be changed",
            });
          if (input.parentId) {
            const [parent] = await tx
              .select()
              .from(archiveDirectories)
              .where(eq(archiveDirectories.id, input.parentId));
            if (!parent || parent.parentId || parent.id === directoryKey)
              throw new TRPCError({
                code: "BAD_REQUEST",
                message: "Choose a top-level category as parent",
              });
          }
          const values = {
            parentId: input.parentId,
            name: input.name,
            position: input.position,
            archived: input.archived,
          };
          await tx
            .insert(archiveDirectories)
            .values({ id: directoryKey, ...values })
            .onDuplicateKeyUpdate({ set: values });
          await tx.insert(archiveAudit).values({
            actor: ctx.user ? String(ctx.user.id) : "dashboard-admin",
            action: "directory.saved",
            target: directoryKey,
          });
        });
        return { id: directoryKey };
      }),
    adminDirectories: admin.query(async () =>
      (await database())
        .select()
        .from(archiveDirectories)
        .orderBy(asc(archiveDirectories.position))
    ),
    requestCopy: reader
      .input(z.object({ entryId: id }))
      .mutation(async ({ ctx, input }) => {
        const db = await database();
        return db.transaction(async tx => {
          const accountKey = copyRequestAccountKey(ctx.user.id);
          // One persistent lock per account serializes concurrent submissions,
          // across tabs, devices and server instances. Initialize an expired window
          // so requests made earlier today (before deployment) are counted as well.
          await tx.insert(archiveRateLimits).values({
            key: accountKey, attempts: 0, windowStart: new Date("2000-01-01T00:00:00Z"),
          }).onDuplicateKeyUpdate({ set: { key: accountKey } });
          const [account] = await tx.select().from(archiveRateLimits)
            .where(eq(archiveRateLimits.key, accountKey)).for("update");
          const now = new Date();
          const { start, end } = copyRequestDay(now);
          const [entry] = await tx.select({
            id: archiveEntries.id,
            title: archiveEntries.title,
            directoryName: archiveDirectories.name,
          }).from(archiveEntries)
            .innerJoin(archiveDirectories, eq(archiveDirectories.id, archiveEntries.directoryId))
            .where(and(
              eq(archiveEntries.id, input.entryId),
              isStaff(ctx.user) ? undefined : and(eq(archiveEntries.archived, false), activeDirectory)
            )).limit(1);
          if (!entry) {
            throw new TRPCError({ code: "NOT_FOUND", message: "Archive entry not available" });
          }
          const entryKey = copyRequestEntryKey(ctx.user.id, entry.id);
          const [marker] = await tx.select({ key: archiveRateLimits.key }).from(archiveRateLimits)
            .where(and(eq(archiveRateLimits.key, entryKey), gte(archiveRateLimits.windowStart, start)));
          const [previousToday] = await tx.select({ id: archiveCopyRequests.id })
            .from(archiveCopyRequests).where(and(
              eq(archiveCopyRequests.userId, ctx.user.id),
              eq(archiveCopyRequests.entryId, entry.id),
              gte(archiveCopyRequests.requestedAt, start)
            )).limit(1);
          // A retry or duplicate from any device is idempotent, even if the
          // administrator has already handled the original request today.
          if (marker || previousToday) return { success: true, requestedUntil: end.getTime() };
          let attempts = account.attempts;
          if (account.windowStart.getTime() !== start.getTime()) {
            const [historical] = await tx.select({ count: sql<number>`COUNT(*)` })
              .from(archiveCopyRequests).where(and(
                eq(archiveCopyRequests.userId, ctx.user.id), gte(archiveCopyRequests.requestedAt, start)
              ));
            attempts = Number(historical?.count || 0);
          }
          if (attempts >= COPY_REQUESTS_PER_DAY) {
            // Do not disclose the numerical quota to the reader.
            throw new TRPCError({ code: "TOO_MANY_REQUESTS", message: "Unable to send your request at this time. Please try again later." });
          }
          // A still-pending older request remains in the inbox rather than
          // generating duplicate work for the administrator.
          await tx.insert(archiveCopyRequests).values({
            entryId: entry.id,
            entryTitle: entry.title,
            directoryName: entry.directoryName,
            userId: ctx.user.id,
            requesterName: ctx.user.name,
            requesterEmail: ctx.user.email,
            requestedAt: now,
          }).onDuplicateKeyUpdate({ set: { id: sql`${archiveCopyRequests.id}` } });
          await tx.insert(archiveRateLimits).values({
            key: entryKey, attempts: 1, windowStart: start,
          }).onDuplicateKeyUpdate({ set: { attempts: 1, windowStart: start } });
          await tx.update(archiveRateLimits).set({ attempts: attempts + 1, windowStart: start })
            .where(eq(archiveRateLimits.key, accountKey));
          return { success: true, requestedUntil: end.getTime() };
        });
      }),
    copyRequestCount: admin.query(async () => {
      const db = await database();
      const [result] = await db.select({ count: sql<number>`COUNT(*)` })
        .from(archiveCopyRequests).where(eq(archiveCopyRequests.pending, true));
      return { pending: Number(result?.count || 0) };
    }),
    copyRequests: admin
      .input(z.object({
        page: z.number().int().min(0).max(10000).default(0),
        filter: z.enum(["pending", "handled", "all"]).default("pending"),
      }))
      .query(async ({ input }) => {
        const db = await database();
        const rows = await db.select({
          ...getTableColumns(archiveCopyRequests),
          entryArchived: archiveEntries.archived,
        }).from(archiveCopyRequests)
          .innerJoin(archiveEntries, eq(archiveEntries.id, archiveCopyRequests.entryId))
          .where(input.filter === "pending" ? eq(archiveCopyRequests.pending, true)
            : input.filter === "handled" ? isNull(archiveCopyRequests.pending) : undefined)
          .orderBy(desc(archiveCopyRequests.requestedAt), desc(archiveCopyRequests.id))
          .limit(51).offset(input.page * 50);
        return { items: rows.slice(0, 50), hasMore: rows.length > 50 };
      }),
    handleCopyRequest: admin
      .input(z.object({ id }))
      .mutation(async ({ ctx, input }) => {
        const db = await database();
        await db.transaction(async tx => {
          const [request] = await tx.select({ pending: archiveCopyRequests.pending })
            .from(archiveCopyRequests).where(eq(archiveCopyRequests.id, input.id)).for("update");
          if (!request) throw new TRPCError({ code: "NOT_FOUND", message: "Request not found" });
          if (!request.pending) return;
          const actor = ctx.user?.role === "admin" ? String(ctx.user.id) : "dashboard-admin";
          await tx.update(archiveCopyRequests).set({
            pending: null,
            handledAt: sql`CURRENT_TIMESTAMP`,
            handledBy: actor,
          }).where(eq(archiveCopyRequests.id, input.id));
          await tx.insert(archiveAudit).values({
            actor, action: "copy_request.handled", target: String(input.id),
          });
        });
        return { success: true };
      }),
    entries: reader
      .input(
        z.object({
          directoryId: directoryId.optional(),
          categoryId: directoryId.optional(),
          entryId: id.optional(),
          query: z.string().max(300).default(""),
          tag: z.string().max(48).default(""),
          author: z.string().max(300).default(""),
          fileType: z.string().max(120).default(""),
          dateFrom: z.string().date().optional(),
          dateTo: z.string().date().optional(),
          sort: z.enum(["newest", "oldest", "relevance"]).default("newest"),
          archived: z.boolean().default(false),
          page: z.number().int().min(0).max(10000).default(0),
        })
      )
      .query(async ({ ctx, input }) => {
        const db = await database();
        const conditions: SQL[] = [
          eq(archiveEntries.archived, isStaff(ctx.user) && input.archived),
        ];
        if (!isStaff(ctx.user)) conditions.push(activeDirectory);
        if (input.entryId)
          conditions.push(eq(archiveEntries.id, input.entryId));
        if (input.directoryId)
          conditions.push(eq(archiveEntries.directoryId, input.directoryId));
        if (input.categoryId)
          conditions.push(
            sql`${archiveEntries.directoryId} IN (SELECT id FROM archive_directories WHERE parentId = ${input.categoryId})`
          );
        if (input.tag)
          conditions.push(
            sql`JSON_CONTAINS(${archiveEntries.tags}, ${JSON.stringify(input.tag)})`
          );
        if (input.author)
          conditions.push(
            like(archiveEntries.sourceAuthor, `%${input.author}%`)
          );
        if (input.dateFrom)
          conditions.push(
            sql`${archiveEntries.createdAt} >= ${input.dateFrom}`
          );
        if (input.dateTo)
          conditions.push(
            sql`${archiveEntries.createdAt} < DATE_ADD(${input.dateTo}, INTERVAL 1 DAY)`
          );
        if (input.fileType)
          conditions.push(
            sql`EXISTS (SELECT 1 FROM archive_attachments f WHERE f.entryId = ${archiveEntries.id} AND f.mime = ${input.fileType})`
          );
        const query = searchQuery(input.query);
        const score = query
          ? sql<number>`MATCH(${archiveEntries.searchText}) AGAINST (${query} IN BOOLEAN MODE)`
          : sql<number>`0`;
        if (query)
          conditions.push(
            or(
              sql`${score} > 0`,
              sql`EXISTS (SELECT 1 FROM archive_directories d LEFT JOIN archive_directories p ON d.parentId = p.id WHERE d.id = ${archiveEntries.directoryId} AND (MATCH(d.name) AGAINST (${query} IN BOOLEAN MODE) OR MATCH(p.name) AGAINST (${query} IN BOOLEAN MODE)))`
            )!
          );
        const where = and(...conditions);
        const [countResult, entries] = await Promise.all([
          db
            .select({ count: sql<number>`COUNT(*)` })
            .from(archiveEntries)
            .where(where),
          db
            .select({ entry: entryColumns, operator: users.name, score })
            .from(archiveEntries)
            .leftJoin(users, eq(users.id, archiveEntries.authorId))
            .where(where)
            .orderBy(
              input.query && input.sort === "relevance"
                ? desc(score)
                : desc(archiveEntries.pinned),
              input.sort === "oldest"
                ? asc(archiveEntries.createdAt)
                : desc(archiveEntries.createdAt),
              desc(archiveEntries.id)
            )
            .limit(30)
            .offset(input.page * 30),
        ]);
        const files = entries.length
          ? await db
              .select({
                id: archiveAttachments.id,
                entryId: archiveAttachments.entryId,
                filename: archiveAttachments.filename,
                mime: archiveAttachments.mime,
                bytes: archiveAttachments.bytes,
                indexStatus: archiveAttachments.indexStatus,
              })
              .from(archiveAttachments)
              .where(
                inArray(
                  archiveAttachments.entryId,
                  entries.map(e => e.entry.id)
                )
              )
          : [];
        // Only return this reader's cooldown state for the entries on this page.
        // The remaining daily quota and all other users' requests stay server-side.
        const { start, end } = copyRequestDay();
        const entryIds = entries.map(e => e.entry.id);
        const keys = entryIds.map(entryId => copyRequestEntryKey(ctx.user.id, entryId));
        const [markers, recent] = entryIds.length ? await Promise.all([
          db.select({ key: archiveRateLimits.key }).from(archiveRateLimits)
            .where(and(inArray(archiveRateLimits.key, keys), gte(archiveRateLimits.windowStart, start))),
          db.select({ entryId: archiveCopyRequests.entryId }).from(archiveCopyRequests)
            .where(and(eq(archiveCopyRequests.userId, ctx.user.id),
              inArray(archiveCopyRequests.entryId, entryIds), gte(archiveCopyRequests.requestedAt, start))),
        ]) : [[], []];
        const requestedKeys = new Set(markers.map(marker => marker.key));
        const requestedEntries = new Set(recent.map(request => request.entryId));
        return {
          total: Number(countResult[0]?.count || 0),
          items: entries.map(({ entry, operator }) => ({
            ...entry,
            operator,
            copyRequestedUntil: requestedEntries.has(entry.id) || requestedKeys.has(copyRequestEntryKey(ctx.user.id, entry.id))
              ? end.getTime() : null,
            attachments: files.filter(f => f.entryId === entry.id),
          })),
        };
      }),
    saveEntry: operator
      .input(entryFields.extend({ id: id.optional() }))
      .mutation(async ({ input, ctx }) => {
        if (!input.body.trim() && !input.attachmentIds.length)
          throw new TRPCError({
            code: "BAD_REQUEST",
            message: "Enter content or attach a file",
          });
        const db = await database();
        return db.transaction(async tx => {
          const [directory] = await tx
            .select()
            .from(archiveDirectories)
            .where(eq(archiveDirectories.id, input.directoryId));
          if (!directory?.parentId || directory.archived)
            throw new TRPCError({
              code: "BAD_REQUEST",
              message: "Choose an active subcategory",
            });
          const files = input.attachmentIds.length
            ? await tx
                .select()
                .from(archiveAttachments)
                .where(inArray(archiveAttachments.id, input.attachmentIds))
                .for("update")
            : [];
          if (
            files.length !== new Set(input.attachmentIds).size ||
            files.some(
              f =>
                f.entryId !== (input.id || null) &&
                (f.entryId !== null || f.uploadedBy !== ctx.user.id)
            )
          )
            throw new TRPCError({
              code: "FORBIDDEN",
              message: "Attachment is not available",
            });
          const { id: entryId, attachmentIds: _files, ...values } = input;
          const searchText = entrySearchText(input, files);
          let savedId = entryId;
          if (savedId) {
            const [existing] = await tx
              .select()
              .from(archiveEntries)
              .where(eq(archiveEntries.id, savedId))
              .for("update");
            if (!existing) throw new TRPCError({ code: "NOT_FOUND" });
            await tx
              .update(archiveEntries)
              .set({ ...values, searchText })
              .where(eq(archiveEntries.id, savedId));
            // Detached files remain private and cannot be downloaded without an entry.
            await tx
              .update(archiveAttachments)
              .set({ entryId: null })
              .where(eq(archiveAttachments.entryId, savedId));
          } else {
            const result = await tx
              .insert(archiveEntries)
              .values({ ...values, searchText, authorId: ctx.user.id })
              .$returningId();
            savedId = result[0].id;
          }
          if (files.length)
            await tx
              .update(archiveAttachments)
              .set({ entryId: savedId })
              .where(
                inArray(
                  archiveAttachments.id,
                  files.map(f => f.id)
                )
              );
          await tx.insert(archiveAudit).values({
            actor: String(ctx.user.id),
            action: entryId ? "entry.edited" : "entry.created",
            target: String(savedId),
          });
          return { id: savedId };
        });
      }),
    moderate: operator
      .input(
        z.object({
          id,
          pinned: z.boolean().optional(),
          archived: z.boolean().optional(),
          directoryId: directoryId.optional(),
        })
      )
      .mutation(async ({ ctx, input }) => {
        const db = await database();
        await db.transaction(async tx => {
          if (input.directoryId) {
            const [directory] = await tx
              .select()
              .from(archiveDirectories)
              .where(eq(archiveDirectories.id, input.directoryId));
            if (!directory?.parentId || directory.archived)
              throw new TRPCError({
                code: "BAD_REQUEST",
                message: "Choose an active subcategory",
              });
          }
          const { id: entryId, ...values } = input;
          await tx
            .update(archiveEntries)
            .set(values)
            .where(eq(archiveEntries.id, entryId));
          await tx.insert(archiveAudit).values({
            actor: String(ctx.user.id),
            action:
              input.archived === true
                ? "entry.archived"
                : input.archived === false
                  ? "entry.restored"
                  : "entry.moderated",
            target: String(entryId),
          });
        });
        return { success: true };
      }),
  });
}
