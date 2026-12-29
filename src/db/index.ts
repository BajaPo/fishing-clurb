import { drizzle, type NodePgDatabase } from "drizzle-orm/node-postgres";
import { Pool } from "pg";
import * as schema from "./schema";

type Db = NodePgDatabase<typeof schema>;
/** A transaction, or the plain database. */
export type Tx = Db | Parameters<Parameters<Db["transaction"]>[0]>[0];

const store = globalThis as unknown as { __pool?: Pool };

function connect(): Db {
  if (!process.env.DATABASE_URL) throw new Error("DATABASE_URL is not set");
  store.__pool ??= new Pool({ connectionString: process.env.DATABASE_URL, max: 5, idleTimeoutMillis: 10_000 });
  return drizzle(store.__pool, { schema });
}

let cached: Db | undefined;
/** Connects on first use, so a build doesn't need a database. */
export const db: Db = new Proxy({} as Db, {
  get(_, prop) {
    cached ??= connect();
    const value = Reflect.get(cached, prop);
    return typeof value === "function" ? value.bind(cached) : value;
  },
});

export const closeDb = async () => { await store.__pool?.end(); store.__pool = undefined; cached = undefined; };
