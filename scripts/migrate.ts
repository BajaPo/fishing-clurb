import { config } from "dotenv";
config({ path: [".env.local", ".env"], quiet: true });
import { drizzle } from "drizzle-orm/node-postgres";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import { Client } from "pg";
import { addStarterContent, installWaiver } from "../src/db/starter";

async function main() {
  const url = process.env.DATABASE_URL_UNPOOLED ?? process.env.DATABASE_URL;
  if (!url) {
    console.warn("DATABASE_URL is not set, so no database changes were made.");
    return;
  }
  const client = new Client({ connectionString: url });
  await client.connect();
  try {
    await client.query("select pg_advisory_lock(7201)"); // one deploy at a time
    const db = drizzle(client);
    await migrate(db, { migrationsFolder: "./drizzle" });
    const added = await db.transaction((tx) => addStarterContent(tx as never));
    await db.transaction((tx) => installWaiver(tx as never));
    console.log(`Database is up to date.${added ? " Added starter content (spots and outings unpublished)." : ""}`);
  } finally {
    await client.end();
  }
}
main().catch((e) => { console.error(e); process.exit(1); });
