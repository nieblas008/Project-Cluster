import { fileURLToPath } from "node:url";
import { loadConfig } from "./config.ts";
import { migrateDb, openDb } from "./db/index.ts";
import { start } from "./server.ts";

const config = loadConfig();

// One process runs the office, so it is safe to bring the database up to date before opening the door.
const setup = openDb(config.DATABASE_URL);
await migrateDb(setup.db, fileURLToPath(new URL("../drizzle", import.meta.url)));
await setup.close();

const running = await start(config, { webRoot: fileURLToPath(new URL("../../web/dist", import.meta.url)) });
console.log(`Cluster is open at ${config.APP_URL} (port ${config.PORT})`);
if (!config.LIVEKIT_URL) console.log("LiveKit is not configured: the office runs without audio and video.");

for (const signal of ["SIGINT", "SIGTERM"] as const) {
  process.once(signal, () => {
    console.log("Closing the office…");
    void running.stop().then(() => process.exit(0));
  });
}
