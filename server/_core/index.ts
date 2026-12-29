import "dotenv/config";
import { registerArchiveStorage } from "../archive/storage";
import { startArchiveIndexer } from "../archive/indexer";
import { ARCHIVE_UNDER_CONSTRUCTION } from "../../shared/archiveAvailability";
import express from "express";
import { createServer } from "http";
import net from "net";
import { createExpressMiddleware } from "@trpc/server/adapters/express";
import { registerStorageProxy } from "./storageProxy";
import { appRouter } from "../routers";
import { createContext } from "./context";
import { registerCodexPublisherApi } from "./codexPublisher";
import { handleStripeWebhook } from "./stripeCheckout";
import { registerSeoRoutes } from "./seo";
import { registerLibraryCovers } from "./libraryCovers";
import { serveStatic, setupVite } from "./vite";

function isPortAvailable(port: number): Promise<boolean> {
  return new Promise(resolve => {
    const server = net.createServer();
    server.listen(port, () => {
      server.close(() => resolve(true));
    });
    server.on("error", () => resolve(false));
  });
}

async function findAvailablePort(startPort: number = 3000): Promise<number> {
  for (let port = startPort; port < startPort + 20; port++) {
    if (await isPortAvailable(port)) {
      return port;
    }
  }
  throw new Error(`No available port found starting from ${startPort}`);
}

async function startServer() {
  const app = express();
  const server = createServer(app);
  app.post("/api/stripe/webhook", express.raw({ type: "application/json" }), handleStripeWebhook);
  registerArchiveStorage(app);
  if (!ARCHIVE_UNDER_CONSTRUCTION) startArchiveIndexer();
  // Configure body parser with larger size limit for file uploads
  app.use(express.json({ limit: "50mb" }));
  app.use(express.urlencoded({ limit: "50mb", extended: true }));
  registerCodexPublisherApi(app);
  registerStorageProxy(app);
  registerLibraryCovers(app);
  app.use(["/login", "/forgot-password", "/reset-password"], (_req, res, next) => {
    res.setHeader("Cache-Control", "private, no-store");
    res.setHeader("Referrer-Policy", "no-referrer");
    next();
  });
  registerSeoRoutes(app);
  // tRPC API
  app.use(
    "/api/trpc",
    // Let crawlers fetch public rendering data, without indexing raw JSON as
    // a search result. Authentication/authorization remain unchanged.
    (req, res, next) => {
      res.setHeader("X-Robots-Tag", "noindex, nofollow");
      if (/(?:^|[,/])(?:auth|adminAuth)\./.test(req.path)) {
        res.setHeader("Cache-Control", "private, no-store");
        res.setHeader("Referrer-Policy", "no-referrer");
      }
      next();
    },
    createExpressMiddleware({
      router: appRouter,
      createContext,
    })
  );
  // development mode uses Vite, production mode uses static files
  if (process.env.NODE_ENV === "development") {
    await setupVite(app, server);
  } else {
    serveStatic(app);
  }

  const preferredPort = parseInt(process.env.PORT || "3000");
  const port = await findAvailablePort(preferredPort);

  if (port !== preferredPort) {
    console.log(`Port ${preferredPort} is busy, using port ${port} instead`);
  }

  server.listen(port, () => {
    console.log(`Server running on http://localhost:${port}/`);
  });
}

startServer().catch(console.error);
