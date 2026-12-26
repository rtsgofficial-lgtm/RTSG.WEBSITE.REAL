import { describe, expect, it, vi } from "vitest";
import { appRouter } from "../routers";
import { registerArchiveStorage } from "./storage";
import { ARCHIVE_UNDER_CONSTRUCTION } from "../../shared/archiveAvailability";
import type { TrpcContext } from "../_core/context";

describe.runIf(ARCHIVE_UNDER_CONSTRUCTION)("paused archive", () => {
  function context(role: "admin" | "user" | null): TrpcContext {
    return {
      user: role ? { id: 1, role } as TrpcContext["user"] : null,
      req: { headers: {} } as TrpcContext["req"],
      res: { setHeader: vi.fn() } as unknown as TrpcContext["res"],
    };
  }

  it("blocks browsing, redemption and new checkout for visitors, readers and staff", async () => {
    for (const role of [null, "user", "admin"] as const) {
      const caller = appRouter.createCaller(context(role));
      for (const operation of [
        () => caller.archive.directories(),
        () => caller.archive.status(),
        () => caller.archive.entries({ query: "search" }),
        () => caller.archive.redeem({ code: "example" }),
        () => caller.archive.checkout(),
      ]) {
        await expect(operation()).rejects.toMatchObject({ code: "SERVICE_UNAVAILABLE" });
      }
    }
    await expect(appRouter.createCaller(context("admin")).archive.policy()).rejects.toMatchObject({ code: "SERVICE_UNAVAILABLE" });
  });

  it("blocks direct file requests without calling downstream handlers", () => {
    let gate: ((req: unknown, res: unknown, next: () => void) => void) | undefined;
    const app = {
      use: (route: unknown, middleware: typeof gate) => { if (route === "/api/archive") gate = middleware; },
      post: vi.fn(),
      get: vi.fn(),
    };
    registerArchiveStorage(app as never);
    const response = { status: vi.fn(), json: vi.fn() };
    response.status.mockReturnValue(response);
    const next = vi.fn();
    expect(gate).toBeDefined();
    gate!({}, response, next);
    expect(response.status).toHaveBeenCalledWith(503);
    expect(next).not.toHaveBeenCalled();
  });

  it("retains authentication for existing customer billing portal", async () => {
    await expect(appRouter.createCaller(context(null)).archive.portal()).rejects.toMatchObject({ code: "UNAUTHORIZED" });
  });
});
