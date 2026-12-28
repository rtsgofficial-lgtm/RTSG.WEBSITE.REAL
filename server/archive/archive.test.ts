import { beforeEach, describe, expect, it, vi } from "vitest";
import { getTableName } from "drizzle-orm";
import { readFileSync } from "node:fs";
import { appRouter } from "../routers";
import { getDb } from "../db";
import {
  accessStatus,
  assertSameOrigin,
  consumeAttempt,
  evaluateAccess,
  hashCode,
  parsePolicy,
  redeemCode,
  updatePolicy,
  verifyCode,
} from "./access";
import { searchQuery } from "./router";
import { safeFile, privateStorage, archiveStorageConfigured } from "./storage";
import type { TrpcContext } from "../_core/context";
vi.mock("../db", () => ({ getDb: vi.fn() }));
// Exercise the underlying archive functionality independently of the temporary release lock.
vi.mock("../../shared/archiveAvailability", () => ({ ARCHIVE_UNDER_CONSTRUCTION: false }));

type Row = Record<string, any>;
let tables: Record<string, Row[]>;
function matches(condition: any, row: Row) {
  const column = condition?.queryChunks?.find(
    (c: any) => c && typeof c === "object" && "name" in c && "table" in c
  );
  const param = condition?.queryChunks?.find(
    (c: any) => c?.constructor?.name === "Param"
  );
  return !column || !param || row[column.name] === param.value;
}
function fakeDatabase() {
  return {
    select: () => ({
      from: (table: any) => {
        let condition: any;
        const name = getTableName(table);
        const query: any = {
          where: (c: any) => {
            condition = c;
            return query;
          },
          for: () => query,
          then: (resolve: any, reject: any) =>
            Promise.resolve(
              (tables[name] || [])
                .filter(row => matches(condition, row))
                .map(row => ({ ...row }))
            ).then(resolve, reject),
        };
        return query;
      },
    }),
    insert: (table: any) => ({
      values: (values: Row) => {
        const name = getTableName(table);
        let set: Row | undefined;
        const run = () => {
          const list = (tables[name] ||= []);
          const key =
            name === "site_settings" || name === "archive_rate_limits"
              ? "key"
              : name === "archive_grants"
                ? "userId"
                : "id";
          const existing =
            values[key] !== undefined
              ? list.find(row => row[key] === values[key])
              : undefined;
          if (existing && set) Object.assign(existing, set);
          else if (!existing)
            list.push({ revoked: false, createdAt: new Date(), ...values });
        };
        const query: any = {
          onDuplicateKeyUpdate: (input: { set: Row }) => {
            set = input.set;
            return query;
          },
          then: (resolve: any, reject: any) =>
            Promise.resolve().then(run).then(resolve, reject),
        };
        return query;
      },
    }),
    update: (table: any) => ({
      set: (values: Row) => ({
        where: async (condition: any) => {
          for (const row of tables[getTableName(table)] || [])
            if (matches(condition, row)) Object.assign(row, values);
        },
      }),
    }),
    transaction: async (fn: any): Promise<any> => {
      const snapshot = structuredClone(tables);
      try {
        return await fn(fakeDatabase());
      } catch (error) {
        tables = snapshot;
        throw error;
      }
    },
  };
}
const user = {
  id: 11,
  role: "user",
  openId: "archive-test-user",
  email: "reader@example.com",
  name: "Reader",
  loginMethod: "local",
  avatarUrl: null,
  profileBio: null,
  isMuted: false,
  createdAt: new Date(),
  updatedAt: new Date(),
  lastSignedIn: new Date(),
} as const;
function context(
  role: "user" | "moderator" | "admin" | null = "user"
): TrpcContext {
  return {
    user: role ? { ...user, role } : null,
    req: {
      headers: {},
      socket: { remoteAddress: "127.0.0.1" },
    } as TrpcContext["req"],
    res: { setHeader: vi.fn() } as unknown as TrpcContext["res"],
  };
}
beforeEach(() => {
  tables = {};
  vi.mocked(getDb).mockResolvedValue(fakeDatabase() as any);
});

describe("archive access policy", () => {
  it("fails closed on absent or malformed policy", () => {
    expect(parsePolicy()).toEqual({ enabled: false, hash: "" });
    expect(parsePolicy("broken")).toEqual({ enabled: false, hash: "" });
    expect(parsePolicy('{"enabled":"true"}').enabled).toBe(false);
  });
  it("hashes codes with unique salts and validates exact submissions", async () => {
    const first = await hashCode("example-secret-123");
    const second = await hashCode("example-secret-123");
    expect(first).not.toBe(second);
    expect(first).not.toContain("example-secret-123");
    expect(await verifyCode("example-secret-123", first)).toBe(true);
    expect(await verifyCode("wrong", first)).toBe(false);
    expect(await verifyCode("anything", "invalid")).toBe(false);
  });
  it("enables, disables, and re-enables persistent grants without touching subscriptions", async () => {
    await updatePolicy("admin", true, "example-secret-123");
    await redeemCode(11, "example-secret-123", "127.0.0.1");
    expect((await accessStatus({ ...user })).allowed).toBe(true);
    await updatePolicy("admin", false);
    expect((await accessStatus({ ...user })).allowed).toBe(false);
    await expect(
      redeemCode(11, "example-secret-123", "127.0.0.1")
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
    tables.archive_subscriptions = [
      { userId: 11, status: "active", paidUntil: new Date(Date.now() + 60000) },
    ];
    expect((await accessStatus({ ...user })).allowed).toBe(true);
    tables.archive_subscriptions = [];
    await updatePolicy("admin", true);
    expect((await accessStatus({ ...user })).allowed).toBe(true);
    const logs = JSON.stringify(tables.archive_audit);
    expect(logs).toContain("code.disabled");
    expect(logs).not.toContain("example-secret-123");
  });
  it("blocks enabling without a configured code", async () => {
    await expect(updatePolicy("admin", true)).rejects.toMatchObject({
      code: "BAD_REQUEST",
    });
  });
  it("rotates only future redemptions and never restores revoked grants by redemption", async () => {
    await updatePolicy("admin", true, "example-secret-123");
    await redeemCode(11, "example-secret-123", "127.0.0.1");
    await updatePolicy("admin", true, "replacement-secret-456");
    expect((await accessStatus({ ...user })).allowed).toBe(true);
    await expect(
      redeemCode(12, "example-secret-123", "127.0.0.1")
    ).rejects.toMatchObject({ code: "BAD_REQUEST" });
    tables.archive_grants[0].revoked = true;
    await expect(
      redeemCode(11, "replacement-secret-456", "127.0.0.1")
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
  });
  it("limits attempts persistently and resets after its window", async () => {
    for (let i = 0; i < 5; i++) await consumeAttempt("test-user");
    await expect(consumeAttempt("test-user")).rejects.toMatchObject({
      code: "TOO_MANY_REQUESTS",
    });
    tables.archive_rate_limits[0].windowStart = new Date(
      Date.now() - 16 * 60000
    );
    await expect(consumeAttempt("test-user")).resolves.toBeUndefined();
  });
  it("independently evaluates staff, paid expiry, revocation, and multiple access methods", () => {
    const now = Date.now();
    const grant = { revoked: false };
    expect(evaluateAccess(null, true, grant, [])).toBe(false);
    expect(evaluateAccess(user, false, grant, [])).toBe(false);
    expect(evaluateAccess(user, true, { revoked: true }, [])).toBe(false);
    for (const role of ["admin", "moderator"] as const)
      expect(evaluateAccess({ role }, false, undefined, [])).toBe(true);
    expect(
      evaluateAccess(
        user,
        false,
        undefined,
        [{ status: "active", paidUntil: new Date(now - 1) }],
        now
      )
    ).toBe(false);
    expect(
      evaluateAccess(
        user,
        false,
        undefined,
        [{ status: "past_due", paidUntil: new Date(now + 1) }],
        now
      )
    ).toBe(true);
    expect(
      evaluateAccess(user, true, grant, [
        { status: "canceled", paidUntil: null },
      ])
    ).toBe(true);
    expect(
      evaluateAccess(user, false, undefined, [
        { status: "incomplete", paidUntil: new Date(now + 60000) },
      ])
    ).toBe(false);
  });
});
describe("archive API boundaries", () => {
  it("denies unauthenticated and unpaid directory/search reads", async () => {
    for (const role of [null, "user"] as const) {
      const caller = appRouter.createCaller(context(role));
      await expect(caller.archive.directories()).rejects.toMatchObject({
        code: "FORBIDDEN",
      });
      await expect(
        caller.archive.entries({ query: "secret" })
      ).rejects.toMatchObject({ code: "FORBIDDEN" });
    }
    expect(tables.archive_entries).toBeUndefined();
  });
  it("rejects all reader writes and moderator code-policy changes", async () => {
    await updatePolicy("admin", true, "example-secret-123");
    await redeemCode(11, "example-secret-123", "127.0.0.1");
    const caller = appRouter.createCaller(context());
    await expect(
      caller.archive.saveEntry({ directoryId: "theory", body: "unauthorized" })
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(
      caller.archive.moderate({ id: 1, pinned: true })
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(
      appRouter
        .createCaller(context("moderator"))
        .archive.setPolicy({ enabled: false })
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
  });
  it("exposes only policy flags to admins, and grants no API access after disable", async () => {
    const admin = appRouter.createCaller(context("admin"));
    await admin.archive.setPolicy({
      enabled: true,
      newCode: "example-secret-123",
    });
    expect(await admin.archive.policy()).toEqual({
      enabled: true,
      configured: true,
    });
    await appRouter
      .createCaller(context())
      .archive.redeem({ code: "example-secret-123" });
    await admin.archive.setPolicy({ enabled: false });
    await expect(
      appRouter.createCaller(context()).archive.entries({})
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
  });
  it("rejects cross-site mutations", () => {
    expect(() =>
      assertSameOrigin({ headers: { origin: "https://attacker.invalid" } })
    ).toThrow();
    expect(() =>
      assertSameOrigin({ headers: { "sec-fetch-site": "cross-site" } })
    ).toThrow();
  });
});
describe("archive inputs and seed", () => {
  it("requires a private bucket distinct from the public resources bucket", () => {
    vi.stubEnv("ARCHIVE_R2_BUCKET_NAME", "public");
    vi.stubEnv("R2_BUCKET_NAME", "public");
    expect(() => privateStorage()).toThrow();
    vi.unstubAllEnvs();
  });
  it("requires dedicated credentials and never falls back to public keys", () => {
    vi.stubEnv("ARCHIVE_R2_BUCKET_NAME", "archive-test");
    vi.stubEnv("R2_BUCKET_NAME", "public-test");
    vi.stubEnv("R2_ACCOUNT_ID", "account");
    vi.stubEnv("R2_ACCESS_KEY_ID", "public");
    vi.stubEnv("R2_SECRET_ACCESS_KEY", "public");
    vi.stubEnv("ARCHIVE_R2_ACCESS_KEY_ID", "");
    vi.stubEnv("ARCHIVE_R2_SECRET_ACCESS_KEY", "");
    expect(archiveStorageConfigured()).toBe(false);
    vi.stubEnv("ARCHIVE_R2_ACCESS_KEY_ID", "archive");
    expect(archiveStorageConfigured()).toBe(false);
    vi.stubEnv("ARCHIVE_R2_SECRET_ACCESS_KEY", "archive");
    expect(archiveStorageConfigured()).toBe(true);
    expect(privateStorage().bucket).toBe("archive-test");
    vi.unstubAllEnvs();
  });
  it("rejects executable files, mismatched signatures, and path traversal", () => {
    expect(() => safeFile("evil.html", Buffer.from("<script>"))).toThrow();
    expect(() => safeFile("fake.pdf", Buffer.from("not a pdf"))).toThrow();
    expect(() => safeFile("invalid.txt", Buffer.from([0xff, 0xfe]))).toThrow();
    expect(() => safeFile("binary.txt", Buffer.from([0x01, 0x02]))).toThrow();
    expect(safeFile("../../notes.txt", Buffer.from("notes")).name).not.toMatch(
      /[/\\]/
    );
    expect(safeFile("source.pdf", Buffer.from("%PDF-1.7\n")).mime).toBe(
      "application/pdf"
    );
  });
  it("compiles safe AND keywords and exact phrases", () => {
    expect(searchQuery('soviet "labour time"')).toBe('+soviet* +"labour time"');
    expect(searchQuery("+soviet* -production")).toBe("+soviet* +production*");
  });
  it("seeds nine categories and exactly 90 unique subcategories", () => {
    const sql = readFileSync(
      new URL("../../drizzle/0014_sources_archive.sql", import.meta.url),
      "utf8"
    );
    const rows = [
      ...sql.matchAll(/VALUES \('([^']+)',(NULL|'[^']+'),'([^']+)',\d+\)/g),
    ];
    expect(rows.filter(r => r[2] === "NULL")).toHaveLength(9);
    expect(rows.filter(r => r[2] !== "NULL")).toHaveLength(90);
    expect(new Set(rows.map(r => r[1])).size).toBe(99);
  });
});

describe("archive subscription synchronization", () => {
  const makeSub = (status = "active", paid = true) => ({
    id: "sub_archive",
    customer: "cus_archive",
    status,
    metadata: { checkoutType: "archive", rtsgUserId: "11" },
    items: {
      data: [
        {
          price: {
            id: "price_archive",
            unit_amount: 500,
            currency: "usd",
            recurring: { interval: "month" },
          },
          quantity: 1,
          current_period_end: Math.floor(Date.now() / 1000) + 3600,
        },
      ],
    },
    latest_invoice: {
      status: paid ? "paid" : "open",
      amount_paid: paid ? 500 : 0,
    },
  });
  async function sync(sub: any, created: number) {
    const { handleArchiveStripeEvent } = await import("./billing");
    return handleArchiveStripeEvent(
      { subscriptions: { retrieve: vi.fn().mockResolvedValue(sub) } } as any,
      {
        type: "customer.subscription.updated",
        created,
        data: { object: sub },
      } as any
    );
  }
  it("grants after confirmed payment, handles duplicate and delayed events, and revokes expiry", async () => {
    vi.stubEnv("ARCHIVE_STRIPE_PRICE_ID", "price_archive");
    tables.archive_billing = [{ userId: 11, customerId: "cus_archive" }];
    expect(await sync(makeSub(), 100)).toBe(true);
    expect((await accessStatus({ ...user })).allowed).toBe(true);
    await sync(makeSub(), 100);
    expect(tables.archive_subscriptions).toHaveLength(1);
    await sync(makeSub("past_due", false), 101);
    expect((await accessStatus({ ...user })).allowed).toBe(true); // Only for the already-paid period.
    tables.archive_subscriptions[0].paidUntil = new Date(Date.now() - 1000);
    expect((await accessStatus({ ...user })).allowed).toBe(false);
    await sync(makeSub("active"), 102);
    expect((await accessStatus({ ...user })).allowed).toBe(true);
    await sync(makeSub("canceled"), 103);
    expect((await accessStatus({ ...user })).allowed).toBe(false);
    await sync(makeSub("active"), 102);
    expect((await accessStatus({ ...user })).allowed).toBe(false);
    await updatePolicy("admin", true, "test-access-code");
    await redeemCode(11, "test-access-code", "127.0.0.1");
    expect((await accessStatus({ ...user })).allowed).toBe(true);
    vi.unstubAllEnvs();
  });
  it("never grants for unpaid checkout or a different product", async () => {
    vi.stubEnv("ARCHIVE_STRIPE_PRICE_ID", "price_archive");
    tables.archive_billing = [{ userId: 11, customerId: "cus_archive" }];
    await sync(makeSub("incomplete", false), 100);
    expect((await accessStatus({ ...user })).allowed).toBe(false);
    const wrong = makeSub();
    wrong.items.data[0].price.id = "price_donation";
    await sync(wrong, 101);
    expect((await accessStatus({ ...user })).allowed).toBe(false);
    vi.unstubAllEnvs();
  });
  it("rejects mismatched account identity", async () => {
    tables.archive_billing = [{ userId: 11, customerId: "different_customer" }];
    await expect(sync(makeSub(), 100)).rejects.toThrow("identity mismatch");
    expect(tables.archive_subscriptions).toBeUndefined();
  });
});

describe("protected attachment routes", () => {
  it("denies unauthenticated, disabled and revoked code sessions before loading file metadata", async () => {
    const { registerArchiveStorage } = await import("./storage");
    const { sdk } = await import("../_core/sdk");
    let fileHandler: any;
    const app = {
      use: vi.fn(),
      post: vi.fn(),
      get: (_path: string, handler: any) => {
        fileHandler = handler;
      },
    };
    registerArchiveStorage(app as any);
    const auth = vi.spyOn(sdk, "authenticateRequest");
    const makeRes = () => ({ headersSent: false, sendStatus: vi.fn() });
    auth.mockRejectedValueOnce(new Error("No session"));
    let res = makeRes();
    await fileHandler({ params: { id: "secret-file" } }, res);
    expect(res.sendStatus).toHaveBeenCalledWith(403);
    await updatePolicy("admin", true, "test-access-code");
    await redeemCode(11, "test-access-code", "127.0.0.1");
    await updatePolicy("admin", false);
    auth.mockResolvedValue({ ...user });
    res = makeRes();
    await fileHandler({ params: { id: "secret-file" } }, res);
    expect(res.sendStatus).toHaveBeenCalledWith(403);
    await updatePolicy("admin", true);
    tables.archive_grants[0].revoked = true;
    res = makeRes();
    await fileHandler({ params: { id: "secret-file" } }, res);
    expect(res.sendStatus).toHaveBeenCalledWith(403);
    auth.mockRestore();
  });
});

describe("shared webhook verification", () => {
  it("rejects forged signatures before granting access", async () => {
    const { ENV } = await import("../_core/env");
    const { handleStripeWebhook } = await import("../_core/stripeCheckout");
    const previous = {
      key: ENV.stripeSecretKey,
      secret: ENV.stripeWebhookSecret,
    };
    ENV.stripeSecretKey = "sk_test_archive_verification";
    ENV.stripeWebhookSecret = "whsec_archive_verification";
    const res: any = {
      status: vi.fn().mockReturnThis(),
      send: vi.fn(),
      json: vi.fn(),
    };
    try {
      await handleStripeWebhook(
        {
          headers: { "stripe-signature": "forged" },
          body: Buffer.from('{"type":"invoice.paid"}'),
        } as any,
        res
      );
      expect(res.status).toHaveBeenCalledWith(400);
      expect(tables.archive_subscriptions).toBeUndefined();
      expect(tables.archive_grants).toBeUndefined();
    } finally {
      ENV.stripeSecretKey = previous.key;
      ENV.stripeWebhookSecret = previous.secret;
    }
  });
});
