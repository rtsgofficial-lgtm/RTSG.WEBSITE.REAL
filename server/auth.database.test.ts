import { beforeEach, describe, expect, it, vi } from "vitest";
import { users, userCredentials, passwordResetTokens, loginRateLimits } from "../drizzle/schema";

// Exercise the actual database helpers with a transaction double. The production
// database is intentionally not mutated by regression tests.
const state = vi.hoisted(() => ({ reads: [] as unknown[][], writes: [] as { operation: string; table: unknown; value: unknown }[], transactions: 0 }));
vi.mock("drizzle-orm/mysql2", () => {
  const fake = {
    select: () => {
      const rows = state.reads.shift();
      if (!rows) throw new Error("Unexpected SELECT");
      const query = { from: () => query, where: () => query, limit: () => query, for: () => query, then: (resolve: (v: unknown) => void) => resolve(rows) };
      return query;
    },
    insert: (table: unknown) => ({ values: async (value: unknown) => { state.writes.push({ operation: "insert", table, value }); } }),
    update: (table: unknown) => ({ set: (value: unknown) => ({ where: async () => { state.writes.push({ operation: "update", table, value }); } }) }),
    transaction: async (fn: (tx: unknown) => Promise<unknown>) => { state.transactions++; return fn(fake); },
  };
  return { drizzle: () => fake };
});
import { reserveNewAccount, completeVerifiedPasswordReset, getRecoverableUserByEmail } from "./db";

const account = { id: 12, email: "legacy@example.test", loginMethod: "legacy", role: "admin" };
const candidate = { userId: account.id, email: account.email };
const token = { ...candidate, usedAt: null, expiresAt: new Date(Date.now() + 60000) };
const hash = "synthetic-verified-hash";
beforeEach(() => {
  state.reads.length = 0; state.writes.length = 0; state.transactions = 0;
  vi.stubEnv("DATABASE_URL", "mysql://fake.invalid/fake");
});
describe("account identity invariants", () => {
  it("blocks signup on an existing legacy user row before any credential can be added", async () => {
    state.reads.push([{ id: account.id }]);
    expect(await reserveNewAccount({ name: "Untrusted", email: "LEGACY@example.test" })).toBeNull();
    expect(state.writes).toEqual([]);
  });
  it("does not create a user when an existing credential reserves the mailbox", async () => {
    state.reads.push([], [{ id: 9 }]);
    expect(await reserveNewAccount({ name: "Untrusted", email: account.email })).toBeNull();
    expect(state.writes).toEqual([]);
  });
  it("fails closed for duplicate user mailboxes and mismatched credentials", async () => {
    state.reads.push([account, { ...account, id: 13 }]);
    expect(await getRecoverableUserByEmail(account.email)).toBeNull();
    state.reads.push([account], [{ userId: 99, email: account.email }]);
    expect(await getRecoverableUserByEmail(account.email)).toBeNull();
  });
  it("allows a legacy account with no credential to be recovered only by consuming its valid token", async () => {
    state.reads.push([candidate], [account], [token], []);
    expect(await completeVerifiedPasswordReset("synthetic-token-hash", () => hash)).toBe(true);
    expect(state.transactions).toBe(1);
    expect(state.writes).toEqual([
      { operation: "insert", table: userCredentials, value: { userId: account.id, email: account.email, passwordHash: hash } },
      { operation: "update", table: passwordResetTokens, value: { usedAt: expect.any(Date) } },
      { operation: "update", table: loginRateLimits, value: { failedAttemptCount: 0, lockedUntil: null, lastFailedAt: null } },
    ]);
    expect(state.writes.some(w => w.table === users)).toBe(false);
  });
  it("rejects expired, spent or reassigned tokens with no state changes", async () => {
    for (const invalid of [{ ...token, usedAt: new Date() }, { ...token, expiresAt: new Date(0) }, { ...token, email: "other@example.test" }]) {
      state.reads.push([candidate], [account], [invalid]);
      expect(await completeVerifiedPasswordReset("synthetic-token-hash", () => { throw new Error("Must not hash invalid token"); })).toBe(false);
    }
    expect(state.writes).toEqual([]);
  });
  it("rejects token consumption when the credential belongs to another account", async () => {
    state.reads.push([candidate], [account], [token], [{ userId: 99, email: account.email }]);
    expect(await completeVerifiedPasswordReset("synthetic-token-hash", () => hash)).toBe(false);
    expect(state.writes).toEqual([]);
  });
});
