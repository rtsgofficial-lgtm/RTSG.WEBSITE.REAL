import {
  boolean,
  index,
  mediumtext,
  type AnyMySqlColumn,
  int,
  json,
  mysqlEnum,
  mysqlTable,
  text,
  timestamp,
  uniqueIndex,
  varchar,
} from "drizzle-orm/mysql-core";

/**
 * Core user table backing auth flow.
 */
export const users = mysqlTable("users", {
  id: int("id").autoincrement().primaryKey(),
  openId: varchar("openId", { length: 64 }).notNull().unique(),
  name: text("name"),
  email: varchar("email", { length: 320 }),
  loginMethod: varchar("loginMethod", { length: 64 }),
  role: mysqlEnum("role", ["user", "admin", "moderator"])
    .default("user")
    .notNull(),
  avatarUrl: varchar("avatarUrl", { length: 512 }),
  profileBio: text("profileBio"),
  isMuted: boolean("isMuted").default(false).notNull(),
  createdAt: timestamp("createdAt").defaultNow().notNull(),
  updatedAt: timestamp("updatedAt").defaultNow().onUpdateNow().notNull(),
  lastSignedIn: timestamp("lastSignedIn").defaultNow().notNull(),
});

export const userCredentials = mysqlTable("user_credentials", {
  id: int("id").autoincrement().primaryKey(),
  userId: int("userId").notNull().unique(),
  email: varchar("email", { length: 320 }).notNull().unique(),
  passwordHash: varchar("passwordHash", { length: 256 }).notNull(),
  createdAt: timestamp("createdAt").defaultNow().notNull(),
  updatedAt: timestamp("updatedAt").defaultNow().onUpdateNow().notNull(),
});

export type UserCredential = typeof userCredentials.$inferSelect;
export type InsertUserCredential = typeof userCredentials.$inferInsert;

export const passwordResetTokens = mysqlTable("password_reset_tokens", {
  id: int("id").autoincrement().primaryKey(),
  userId: int("userId").notNull(),
  email: varchar("email", { length: 320 }).notNull(),
  tokenHash: varchar("tokenHash", { length: 64 }).notNull().unique(),
  expiresAt: timestamp("expiresAt").notNull(),
  usedAt: timestamp("usedAt"),
  createdAt: timestamp("createdAt").defaultNow().notNull(),
});

export const loginRateLimits = mysqlTable("login_rate_limits", {
  id: int("id").autoincrement().primaryKey(),
  email: varchar("email", { length: 320 }).notNull().unique(),
  failedAttemptCount: int("failedAttemptCount").default(0).notNull(),
  lockedUntil: timestamp("lockedUntil"),
  lastFailedAt: timestamp("lastFailedAt"),
  updatedAt: timestamp("updatedAt").defaultNow().onUpdateNow().notNull(),
});

export const adminLoginRateLimits = mysqlTable("admin_login_rate_limits", {
  id: int("id").autoincrement().primaryKey(),
  username: varchar("username", { length: 64 }).notNull().unique(),
  failedAttemptCount: int("failedAttemptCount").default(0).notNull(),
  lockedUntil: timestamp("lockedUntil"),
  lastFailedAt: timestamp("lastFailedAt"),
  updatedAt: timestamp("updatedAt").defaultNow().onUpdateNow().notNull(),
});

export const passwordResetRateLimits = mysqlTable(
  "password_reset_rate_limits",
  {
    id: int("id").autoincrement().primaryKey(),
    email: varchar("email", { length: 320 }).notNull().unique(),
    requestCount: int("requestCount").default(0).notNull(),
    windowStartedAt: timestamp("windowStartedAt").notNull(),
    lastRequestedAt: timestamp("lastRequestedAt"),
    updatedAt: timestamp("updatedAt").defaultNow().onUpdateNow().notNull(),
  }
);

export type PasswordResetToken = typeof passwordResetTokens.$inferSelect;
export type LoginRateLimit = typeof loginRateLimits.$inferSelect;
export type AdminLoginRateLimit = typeof adminLoginRateLimits.$inferSelect;
export type PasswordResetRateLimit =
  typeof passwordResetRateLimits.$inferSelect;

export type User = typeof users.$inferSelect;
export type InsertUser = typeof users.$inferInsert;

/**
 * Admin credentials for the hidden /admin dashboard login.
 * Separate from OAuth - uses username/password.
 */
export const adminCredentials = mysqlTable("admin_credentials", {
  id: int("id").autoincrement().primaryKey(),
  username: varchar("username", { length: 64 }).notNull().unique(),
  passwordHash: varchar("passwordHash", { length: 256 }).notNull(),
  createdAt: timestamp("createdAt").defaultNow().notNull(),
  updatedAt: timestamp("updatedAt").defaultNow().onUpdateNow().notNull(),
});

export const adminActionLogs = mysqlTable("admin_action_logs", {
  id: int("id").autoincrement().primaryKey(),
  actorType: varchar("actorType", { length: 32 }).notNull(),
  actorUsername: varchar("actorUsername", { length: 128 }),
  actorUserId: int("actorUserId"),
  actorRole: varchar("actorRole", { length: 32 }),
  action: varchar("action", { length: 128 }).notNull(),
  targetType: varchar("targetType", { length: 64 }),
  targetId: varchar("targetId", { length: 128 }),
  metadata: text("metadata"),
  ipAddress: varchar("ipAddress", { length: 128 }),
  userAgent: varchar("userAgent", { length: 512 }),
  createdAt: timestamp("createdAt").defaultNow().notNull(),
});

export type AdminActionLog = typeof adminActionLogs.$inferSelect;

export const codexPublisherTokens = mysqlTable("codex_publisher_tokens", {
  id: varchar("id", { length: 36 }).primaryKey(),
  name: varchar("name", { length: 128 }).notNull(),
  tokenHash: varchar("token_hash", { length: 64 }).notNull().unique(),
  scopes: json("scopes").$type<string[]>().notNull(),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  expiresAt: timestamp("expires_at"),
  lastUsedAt: timestamp("last_used_at"),
  active: boolean("active").default(true).notNull(),
});

export const codexPublisherLogs = mysqlTable("codex_publisher_logs", {
  id: int("id").autoincrement().primaryKey(),
  tokenId: varchar("token_id", { length: 36 }),
  action: varchar("action", { length: 64 }).notNull(),
  articleId: int("article_id"),
  timestamp: timestamp("timestamp").defaultNow().notNull(),
  ipAddress: varchar("ip", { length: 128 }),
  success: boolean("success").default(false).notNull(),
  errorMessage: text("error_message"),
});

export type CodexPublisherToken = typeof codexPublisherTokens.$inferSelect;
export type CodexPublisherLog = typeof codexPublisherLogs.$inferSelect;

/**
 * Articles (replaces forum threads).
 */
export const articles = mysqlTable("articles", {
  id: int("id").autoincrement().primaryKey(),
  title: varchar("title", { length: 256 }).notNull(),
  content: text("content").notNull(),
  excerpt: varchar("excerpt", { length: 512 }),
  coverImageUrl: varchar("coverImageUrl", { length: 512 }),
  authorId: int("authorId").notNull(),
  isPinned: boolean("isPinned").default(false).notNull(),
  isLocked: boolean("isLocked").default(false).notNull(),
  isPublished: boolean("isPublished").default(false).notNull(),
  viewCount: int("viewCount").default(0).notNull(),
  createdAt: timestamp("createdAt").defaultNow().notNull(),
  updatedAt: timestamp("updatedAt").defaultNow().onUpdateNow().notNull(),
  editedAt: timestamp("editedAt"),
});

export const newsArticles = mysqlTable("news_articles", {
  id: int("id").autoincrement().primaryKey(),
  title: varchar("title", { length: 256 }).notNull(),
  subtitle: varchar("subtitle", { length: 512 }),
  content: text("content").notNull(),
  excerpt: varchar("excerpt", { length: 512 }),
  coverImageUrl: varchar("coverImageUrl", { length: 512 }),
  attributions: text("attributions"),
  category: varchar("category", { length: 64 }).default("Editorials").notNull(),
  tags: text("tags"),
  status: mysqlEnum("status", ["draft", "published"])
    .default("published")
    .notNull(),
  authorId: int("authorId"),
  authorName: varchar("authorName", { length: 128 }).default("RTSG").notNull(),
  authorXUrl: varchar("authorXUrl", { length: 512 }),
  isFeatured: boolean("isFeatured").default(false).notNull(),
  isPublished: boolean("isPublished").default(true).notNull(),
  viewCount: int("viewCount").default(0).notNull(),
  createdAt: timestamp("createdAt").defaultNow().notNull(),
  updatedAt: timestamp("updatedAt").defaultNow().onUpdateNow().notNull(),
  editedAt: timestamp("editedAt"),
  publishedAt: timestamp("publishedAt"),
});

/**
 * News discussions are separate from community articles (their IDs overlap).
 */
export const newsComments = mysqlTable("news_comments", {
  id: int("id").autoincrement().primaryKey(),
  articleId: int("articleId").notNull().references(() => newsArticles.id, { onDelete: "cascade" }),
  authorId: int("authorId").notNull(),
  content: text("content").notNull(),
  createdAt: timestamp("createdAt").defaultNow().notNull(),
}, table => [
  index("news_comments_article_created_idx").on(table.articleId, table.createdAt, table.id),
  index("news_comments_author_idx").on(table.authorId),
]);

/**
 * Comments on articles (replaces forum posts).
 */
export const comments = mysqlTable("comments", {
  id: int("id").autoincrement().primaryKey(),
  content: text("content").notNull(),
  articleId: int("articleId").notNull(),
  authorId: int("authorId").notNull(),
  createdAt: timestamp("createdAt").defaultNow().notNull(),
  updatedAt: timestamp("updatedAt").defaultNow().onUpdateNow().notNull(),
});

/**
 * In-app user notifications.
 */
export const notifications = mysqlTable("notifications", {
  id: int("id").autoincrement().primaryKey(),
  userId: int("userId").notNull(),
  actorId: int("actorId").notNull(),
  type: varchar("type", { length: 64 }).notNull(),
  articleId: int("articleId").notNull(),
  commentId: int("commentId"),
  isRead: boolean("isRead").default(false).notNull(),
  createdAt: timestamp("createdAt").defaultNow().notNull(),
});

export type Notification = typeof notifications.$inferSelect;
export type InsertNotification = typeof notifications.$inferInsert;

/**
 * Editable site pages (About, Resources).
 */
export const sitePages = mysqlTable("site_pages", {
  id: int("id").autoincrement().primaryKey(),
  slug: varchar("slug", { length: 64 }).notNull().unique(),
  title: varchar("title", { length: 256 }).notNull(),
  content: text("content"),
  updatedAt: timestamp("updatedAt").defaultNow().onUpdateNow().notNull(),
});

/**
 * Site settings (construction mode, etc).
 */
export const siteSettings = mysqlTable("site_settings", {
  id: int("id").autoincrement().primaryKey(),
  key: varchar("key", { length: 64 }).notNull().unique(),
  value: text("value").notNull(),
  updatedAt: timestamp("updatedAt").defaultNow().onUpdateNow().notNull(),
});

/**
 * PDF resources for the Resources page.
 */
export const pdfResources = mysqlTable("pdf_resources", {
  id: int("id").autoincrement().primaryKey(),
  title: varchar("title", { length: 256 }).notNull(),
  pdfUrl: varchar("pdfUrl", { length: 512 }).notNull(),
  createdAt: timestamp("createdAt").defaultNow().notNull(),
  updatedAt: timestamp("updatedAt").defaultNow().onUpdateNow().notNull(),
});

export type PdfResource = typeof pdfResources.$inferSelect;
export type InsertPdfResource = typeof pdfResources.$inferInsert;

/**
 * Contact form submissions.
 */
export const contactMessages = mysqlTable("contact_messages", {
  id: int("id").autoincrement().primaryKey(),
  name: varchar("name", { length: 128 }).notNull(),
  email: varchar("email", { length: 320 }).notNull(),
  subject: varchar("subject", { length: 256 }).notNull(),
  message: text("message").notNull(),
  isRead: boolean("isRead").default(false).notNull(),
  createdAt: timestamp("createdAt").defaultNow().notNull(),
});

// Sources Archive: private research content and independent access methods.
export const archiveDirectories = mysqlTable(
  "archive_directories",
  {
    id: varchar("id", { length: 80 }).primaryKey(),
    parentId: varchar("parentId", { length: 80 }).references(
      (): AnyMySqlColumn => archiveDirectories.id
    ),
    name: varchar("name", { length: 160 }).notNull(),
    position: int("position").default(0).notNull(),
    archived: boolean("archived").default(false).notNull(),
  },
  t => [index("archive_parent").on(t.parentId, t.position)]
);
export const archiveEntries = mysqlTable(
  "archive_entries",
  {
    id: int("id").autoincrement().primaryKey(),
    directoryId: varchar("directoryId", { length: 80 })
      .notNull()
      .references(() => archiveDirectories.id),
    authorId: int("authorId")
      .notNull()
      .references(() => users.id),
    title: varchar("title", { length: 300 }).default("").notNull(),
    body: mediumtext("body").notNull(),
    sourceAuthor: varchar("sourceAuthor", { length: 300 })
      .default("")
      .notNull(),
    publicationDate: varchar("publicationDate", { length: 40 })
      .default("")
      .notNull(),
    sourceUrl: text("sourceUrl"),
    description: text("description"),
    language: varchar("language", { length: 80 }).default("").notNull(),
    tags: json("tags").$type<string[]>().notNull(),
    searchText: mediumtext("searchText").notNull(),
    pinned: boolean("pinned").default(false).notNull(),
    archived: boolean("archived").default(false).notNull(),
    createdAt: timestamp("createdAt").defaultNow().notNull(),
    updatedAt: timestamp("updatedAt").defaultNow().onUpdateNow().notNull(),
  },
  t => [
    index("archive_feed").on(t.directoryId, t.archived, t.pinned, t.createdAt),
  ]
);
// Keep submission-time details so an edited entry or account does not change a request.
export const archiveCopyRequests = mysqlTable(
  "archive_copy_requests",
  {
    id: int("id").autoincrement().primaryKey(),
    entryId: int("entryId").notNull().references(() => archiveEntries.id),
    entryTitle: varchar("entryTitle", { length: 300 }).notNull(),
    directoryName: varchar("directoryName", { length: 160 }).notNull(),
    userId: int("userId").notNull(),
    requesterName: text("requesterName"),
    requesterEmail: varchar("requesterEmail", { length: 320 }),
    requestedAt: timestamp("requestedAt").defaultNow().notNull(),
    // MySQL allows multiple NULLs in a unique index. Handled requests retain
    // their history while permitting a new outstanding request for the pair.
    pending: boolean("pending").default(true),
    handledAt: timestamp("handledAt"),
    handledBy: varchar("handledBy", { length: 100 }),
  },
  t => [
    uniqueIndex("archive_copy_request_pending_uq").on(t.entryId, t.userId, t.pending),
    index("archive_copy_request_inbox_idx").on(t.pending, t.requestedAt, t.id),
    index("archive_copy_request_time_idx").on(t.requestedAt, t.id),
  ]
);
export const archiveAttachments = mysqlTable(
  "archive_attachments",
  {
    id: varchar("id", { length: 36 }).primaryKey(),
    entryId: int("entryId").references(() => archiveEntries.id),
    uploadedBy: int("uploadedBy")
      .notNull()
      .references(() => users.id),
    objectKey: varchar("objectKey", { length: 255 }).notNull().unique(),
    filename: varchar("filename", { length: 200 }).notNull(),
    mime: varchar("mime", { length: 120 }).notNull(),
    bytes: int("bytes").notNull(),
    indexStatus: varchar("indexStatus", { length: 40 })
      .default("queued")
      .notNull(),
    extractedText: mediumtext("extractedText"),
    createdAt: timestamp("createdAt").defaultNow().notNull(),
  },
  t => [
    index("archive_entry_files").on(t.entryId),
    index("archive_index_queue").on(t.indexStatus),
  ]
);
export const archiveGrants = mysqlTable("archive_grants", {
  userId: int("userId")
    .primaryKey()
    .references(() => users.id),
  revoked: boolean("revoked").default(false).notNull(),
  createdAt: timestamp("createdAt").defaultNow().notNull(),
});
export const archiveBilling = mysqlTable("archive_billing", {
  userId: int("userId")
    .primaryKey()
    .references(() => users.id),
  customerId: varchar("customerId", { length: 100 }).unique(),
  checkoutId: varchar("checkoutId", { length: 100 }),
});
export const archiveSubscriptions = mysqlTable(
  "archive_subscriptions",
  {
    id: varchar("id", { length: 100 }).primaryKey(),
    userId: int("userId")
      .notNull()
      .references(() => users.id),
    status: varchar("status", { length: 40 }).notNull(),
    paidUntil: timestamp("paidUntil"),
    eventCreated: int("eventCreated").default(0).notNull(),
  },
  t => [index("archive_user_subscription").on(t.userId, t.paidUntil)]
);
export const archiveAudit = mysqlTable(
  "archive_audit",
  {
    id: int("id").autoincrement().primaryKey(),
    actor: varchar("actor", { length: 100 }).notNull(),
    action: varchar("action", { length: 100 }).notNull(),
    target: varchar("target", { length: 100 }).notNull(),
    createdAt: timestamp("createdAt").defaultNow().notNull(),
  },
  t => [index("archive_audit_time").on(t.createdAt)]
);
export const archiveRateLimits = mysqlTable("archive_rate_limits", {
  key: varchar("key", { length: 100 }).primaryKey(),
  attempts: int("attempts").default(0).notNull(),
  windowStart: timestamp("windowStart").notNull(),
});
