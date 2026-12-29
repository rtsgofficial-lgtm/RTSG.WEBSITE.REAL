import { afterEach, describe, expect, it, vi } from "vitest";
import { ENV } from "./_core/env";
import { sendPasswordResetEmail } from "./_core/resendEmail";

const oldKey = ENV.resendApiKey;
afterEach(() => { ENV.resendApiKey = oldKey; vi.unstubAllGlobals(); });
describe("account email transport", () => {
  const resetUrl = "https://rtsg.org/reset-password#token=synthetic-token";
  it("sends the security email to the verified provider endpoint and checks its message ID", async () => {
    ENV.resendApiKey = "synthetic-not-a-real-key";
    const fetchMock = vi.fn().mockResolvedValue(new Response(JSON.stringify({ id: "test-mail" }), { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);
    expect(await sendPasswordResetEmail({ email: "example@example.test", resetUrl, setup: true })).toEqual({ id: "test-mail" });
    const [url, options] = fetchMock.mock.calls[0];
    expect(url).toBe("https://api.resend.com/emails");
    expect(options.redirect).toBe("error");
    const payload = JSON.parse(options.body);
    expect(payload).toMatchObject({ from: ENV.authEmailFrom, to: "example@example.test", subject: "Verify your RTSG email" });
    expect(payload.text).toContain(resetUrl);
    expect(payload.html).toContain(resetUrl);
    expect(options.headers["Idempotency-Key"]).not.toContain("synthetic-token");
  });
  it("reports a rejected mail without leaking the provider response or raw token", async () => {
    ENV.resendApiKey = "synthetic-not-a-real-key";
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response(JSON.stringify({ name: "validation_error", message: resetUrl }), { status: 422 })));
    await expect(sendPasswordResetEmail({ email: "example@example.test", resetUrl })).rejects.toThrow("Resend account email rejected (validation_error, 422)");
  });
});
