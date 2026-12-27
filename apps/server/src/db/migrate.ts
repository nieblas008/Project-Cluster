import { loadConfig } from "../config.ts";
import { migrateDb, openDb } from "./index.ts";

const { db, close } = openDb(loadConfig().DATABASE_URL);
await migrateDb(db);
await close();
console.log("Database is up to date.");
