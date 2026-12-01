import { eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/mysql2";
import mysql, { type Pool } from "mysql2/promise";
import { InsertUser, users } from "../drizzle/schema";
import { ENV } from "./_core/env";

let _pool: Pool | null = null;
let _db: any = null;

function createPool(): Pool | null {
  const url = process.env.DATABASE_URL?.trim();
  if (!url) return null;
  try {
    const parsed = new URL(url);
    const sslEnabled = parsed.protocol === "mysql+ssl:" || parsed.searchParams.get("ssl") === "true" || /tidb|planetscale/i.test(parsed.hostname);
    return mysql.createPool({
      uri: url.replace(/^mysql\+ssl:/, "mysql:"),
      waitForConnections: true,
      connectionLimit: Number(process.env.DB_CONNECTION_LIMIT || 5),
      maxIdle: 2,
      idleTimeout: 30_000,
      enableKeepAlive: true,
      keepAliveInitialDelay: 0,
      connectTimeout: 15_000,
      ssl: sslEnabled ? { minVersion: "TLSv1.2", rejectUnauthorized: false } : undefined,
    });
  } catch (error) {
    console.warn("[Database] Failed to configure TiDB pool:", error);
    return null;
  }
}
export function getPool(): Pool | null { if (!_pool) _pool = createPool(); return _pool; }
export async function getDb() { if (!_db) { const pool = getPool(); if (pool) _db = drizzle(pool); } return _db; }
export async function upsertUser(user: InsertUser): Promise<void> {
  if (!user.openId) throw new Error("User openId is required for upsert");
  const db = await getDb();
  if (!db) throw new Error("Database is not available");
  const values: InsertUser = { openId: user.openId };
  const updateSet: Record<string, unknown> = {};
  for (const field of ["name", "email", "loginMethod"] as const) {
    if (user[field] !== undefined) { values[field] = user[field] ?? null; updateSet[field] = user[field] ?? null; }
  }
  if (user.lastSignedIn !== undefined) { values.lastSignedIn = user.lastSignedIn; updateSet.lastSignedIn = user.lastSignedIn; }
  if (user.role !== undefined) { values.role = user.role; updateSet.role = user.role; }
  else if (user.openId === ENV.ownerOpenId) { values.role = "admin"; updateSet.role = "admin"; }
  values.lastSignedIn ??= new Date();
  if (!Object.keys(updateSet).length) updateSet.lastSignedIn = new Date();
  await db.insert(users).values(values).onDuplicateKeyUpdate({ set: updateSet });
}
export async function getUserByOpenId(openId: string) {
  const db = await getDb();
  if (!db) return undefined;
  const result = await db.select().from(users).where(eq(users.openId, openId)).limit(1);
  return result[0];
}
