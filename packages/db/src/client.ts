import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { drizzle } from "drizzle-orm/node-postgres";
import { Pool } from "pg";
import * as schema from "./schema";

function loadRootEnv(): void {
  const candidates = [
    path.resolve(process.cwd(), ".env"),
    path.resolve(process.cwd(), ".env.local"),
    path.resolve(process.cwd(), "../../.env"),
    path.resolve(process.cwd(), "../../.env.local"),
  ];
  try {
    const here = path.dirname(fileURLToPath(import.meta.url));
    candidates.push(
      path.resolve(here, "../../../.env"),
      path.resolve(here, "../../../.env.local")
    );
  } catch {
    // ignore in bundled environments
  }

  for (const filePath of candidates) {
    if (!fs.existsSync(filePath)) continue;
    const lines = fs.readFileSync(filePath, "utf8").split(/\r?\n/);
    for (const rawLine of lines) {
      const line = rawLine.trim();
      if (!line || line.startsWith("#")) continue;
      const eq = line.indexOf("=");
      if (eq === -1) continue;
      const key = line.slice(0, eq).trim();
      let val = line.slice(eq + 1).trim();
      // Strip accidental trailing shell line-continuation backslash (e.g. from pasted CLI commands)
      if (val.endsWith("\\")) {
        val = val.slice(0, -1).trim();
      }
      if (
        (val.startsWith('"') && val.endsWith('"')) ||
        (val.startsWith("'") && val.endsWith("'"))
      ) {
        val = val.slice(1, -1);
      }
      if (key && process.env[key] === undefined) {
        process.env[key] = val;
      }
    }
  }
}

loadRootEnv();

const globalForDb = globalThis as unknown as {
  clipperPool?: Pool;
};

export function getDatabaseUrl(): string {
  loadRootEnv();
  return (
    process.env.DATABASE_URL ??
    "postgresql://postgres:postgres@localhost:5432/clipper_ai"
  );
}

export function getPool(): Pool {
  if (!globalForDb.clipperPool) {
    let connectionString = getDatabaseUrl();
    let isLocal = true;
    let disableSsl = false;
    let servername: string | undefined;
    try {
      const parsed = new URL(connectionString);
      const host = parsed.hostname.toLowerCase();
      isLocal = host === "localhost" || host === "127.0.0.1" || host === "::1";
      disableSsl = parsed.searchParams.get("sslmode") === "disable";
      if (!isLocal && !disableSsl) {
        servername = parsed.hostname;
        // Remove sslmode from URL so pg-connection-string doesn't override ssl.rejectUnauthorized
        parsed.searchParams.delete("sslmode");
        connectionString = parsed.toString();
      }
    } catch {
      isLocal = true;
    }

    globalForDb.clipperPool = new Pool({
      connectionString,
      max: 10,
      ...(isLocal || disableSsl
        ? {}
        : { ssl: { rejectUnauthorized: false, ...(servername ? { servername } : {}) } }),
    });
  }
  return globalForDb.clipperPool;
}

export const db = drizzle(getPool(), { schema });
export type Database = typeof db;
