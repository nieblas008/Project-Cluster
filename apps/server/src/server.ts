import { existsSync } from "node:fs";
import { createServer, type Server as HttpServer } from "node:http";
import type { AddressInfo } from "node:net";
import { join } from "node:path";
import { defineRoom, defineServer } from "@colyseus/core";
import { WebSocketTransport } from "@colyseus/ws-transport";
import { toNodeHandler } from "better-auth/node";
import express from "express";
import helmet from "helmet";
import { createAuth } from "./auth.ts";
import type { Config } from "./config.ts";
import { type Db, openDb } from "./db/index.ts";
import { createMedia, type Media } from "./media.ts";
import { Directory } from "./office/directory.ts";
import { OfficeRoom } from "./office/OfficeRoom.ts";
import { createStore } from "./office/store.ts";
import { createApi } from "./routes/api.ts";
import { onError } from "./routes/http.ts";

export type Running = { url: string; db: Db; directory: Directory; http: HttpServer; stop: () => Promise<void> };
export type StartOptions = { media?: Media | null; webRoot?: string };

export async function start(config: Config, options: StartOptions = {}): Promise<Running> {
  const { db, close } = openDb(config.DATABASE_URL);
  const media = options.media === undefined ? createMedia(config) : options.media;
  const directory = new Directory();
  const store = createStore(db);
  const auth = createAuth(db, config);
  OfficeRoom.deps = { store, media, directory, secret: config.AUTH_SECRET };

  const app = express();
  app.set("trust proxy", config.TRUST_PROXY);
  app.disable("x-powered-by");
  app.use(
    helmet({
      contentSecurityPolicy: {
        directives: {
          "default-src": ["'self'"],
          "script-src": ["'self'"],
          "style-src": ["'self'", "'unsafe-inline'"],
          "img-src": ["'self'", "data:", "blob:"],
          "media-src": ["'self'", "blob:", "mediastream:"],
          "font-src": ["'self'", "data:"],
          "worker-src": ["'self'", "blob:"],
          "connect-src": ["'self'", ...(media ? [media.url, media.url.replace(/^ws/, "http")] : [])],
          "frame-ancestors": ["'none'"],
          "upgrade-insecure-requests": config.APP_URL.startsWith("https:") ? [] : null,
        },
      },
      strictTransportSecurity: config.APP_URL.startsWith("https:"),
    }),
  );
  app.all("/api/auth/*splat", toNodeHandler(auth));
  app.use("/api", createApi({ db, auth, config, store, directory, media }));
  const { webRoot } = options;
  if (webRoot && existsSync(webRoot)) {
    app.use("/assets", express.static(join(webRoot, "assets"), { immutable: true, maxAge: "1y", fallthrough: false }));
    app.use(express.static(webRoot, { maxAge: 0, index: false }));
    app.get("/*splat", (req, res, next) => {
      if (req.path.startsWith("/matchmake")) return next();
      res.sendFile(join(webRoot, "index.html"));
    });
  }
  app.use(onError);

  const http = createServer(app);
  const server = defineServer({
    greet: false,
    gracefullyShutdown: false,
    // Browsers always say where they come from. Another site cannot open a socket in somebody's name.
    transport: new WebSocketTransport({
      server: http,
      verifyClient: ({ origin }: { origin?: string }) => !origin || origin === new URL(config.APP_URL).origin,
    }),
    rooms: { office: defineRoom(OfficeRoom).filterBy(["workspaceId"]) },
  });
  await server.listen(config.PORT);
  const { port } = http.address() as AddressInfo;
  return {
    url: `http://localhost:${port}`,
    db,
    directory,
    http,
    stop: async () => {
      await server.gracefullyShutdown(false);
      await close();
    },
  };
}
