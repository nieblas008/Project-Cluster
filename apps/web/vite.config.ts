import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

const server = process.env.SERVER_URL ?? "http://localhost:2567";

export default defineConfig({
  plugins: [react()],
  build: { chunkSizeWarningLimit: 1600 },
  server: {
    port: 5173,
    // Everything the browser needs comes from one origin, as in production.
    proxy: { "/api": server, "/matchmake": server, "^/[\\w-]+/[\\w-]+\\?sessionId=": { target: server, ws: true } },
  },
});
