import type { Express } from "express";
import { ENV } from "./env";

export function registerStorageProxy(app: Express) {
  // The retired Manus signer previously accepted any caller-supplied object
  // key. Keep it disabled unless a migration explicitly names public prefixes.
  const publicPrefixes = (process.env.LEGACY_PUBLIC_STORAGE_PREFIXES || "")
    .split(",").map(prefix => prefix.trim())
    .filter(prefix => /^[a-zA-Z0-9_-]+\/$/.test(prefix));
  app.get("/manus-storage/*", async (req, res) => {
    const key = (req.params as Record<string, string>)[0];
    if (!ENV.forgeApiUrl || !ENV.forgeApiKey || !key ||
        !publicPrefixes.some(prefix => key.startsWith(prefix)) ||
        !/^[a-zA-Z0-9._/-]+$/.test(key) ||
        key.split("/").some(part => !part || part === "." || part === "..")) {
      res.status(404).send("Not found");
      return;
    }
    try {
      const forgeUrl = new URL("v1/storage/presign/get", ENV.forgeApiUrl.replace(/\/+$/, "") + "/");
      forgeUrl.searchParams.set("path", key);
      const response = await fetch(forgeUrl, {
        headers: { Authorization: `Bearer ${ENV.forgeApiKey}` },
        redirect: "error",
        signal: AbortSignal.timeout(5000),
      });
      if (!response.ok) throw new Error("Storage backend rejected request");
      const { url } = (await response.json()) as { url: string };
      const target = new URL(url);
      if (target.protocol !== "https:" || target.username || target.password) throw new Error("Invalid storage URL");
      res.set("Cache-Control", "private, no-store");
      res.redirect(307, target.href);
    } catch {
      console.error("[StorageProxy] Legacy storage request failed");
      res.status(502).send("Storage proxy error");
    }
  });
}
