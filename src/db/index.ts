import "dotenv/config";
import { drizzle } from "drizzle-orm/node-postgres";
import { Pool } from "pg";
import * as schema from "./schema.ts";

export function getDatabaseUrl(): string | undefined {
  const raw = process.env.DATABASE_URL?.trim();
  if (!raw || raw.includes("[USER]") || raw.includes("[NEON_HOST]")) return undefined;

  try {
    const parsed = new URL(raw);
    if (parsed.protocol !== "postgres:" && parsed.protocol !== "postgresql:") {
      return undefined;
    }
  } catch {
    return undefined;
  }

  const isLocal = /@(127\.0\.0\.1|localhost)(:|\/|$)/.test(raw);
  if (isLocal || /[?&]sslmode=/i.test(raw)) {
    return raw;
  }

  return raw.includes("?") ? `${raw}&sslmode=require` : `${raw}?sslmode=require`;
}

const globalForDb = globalThis as typeof globalThis & {
  __neonPgPool?: Pool;
};

export function createPgPool(): Pool | null {
  const url = getDatabaseUrl();
  if (!url) return null;

  if (!globalForDb.__neonPgPool) {
    const localConn = /@(127\.0\.0\.1|localhost)(:|\/|$)/.test(url);
    globalForDb.__neonPgPool = new Pool({
      connectionString: url,
      max: process.env.VERCEL ? 5 : 10,
      idleTimeoutMillis: 30_000,
      connectionTimeoutMillis: 10_000,
      ...(localConn ? {} : { ssl: { rejectUnauthorized: false } }),
    });
  }

  return globalForDb.__neonPgPool;
}

export const pool = createPgPool();
export const db = pool ? drizzle(pool, { schema }) : null;
