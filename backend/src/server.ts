import app from "./app.js";
import { assertRuntimeConfig, env } from "./config/env.js";
import { runMigrations } from "./db/migrate.js";

async function start() {
  assertRuntimeConfig();
  // Apply pending migrations on boot so Render-style deploys are one step.
  // Set RUN_MIGRATIONS_ON_BOOT=false to manage migrations manually.
  if (process.env.RUN_MIGRATIONS_ON_BOOT !== "false") {
    const applied = await runMigrations();
    if (applied.length) console.log(`Applied migrations: ${applied.join(", ")}`);
  }
  // Opt-in only (demo/ephemeral deployments): seed base data (+ demo dataset
  // when SEED_DEMO_DATA=true). Never enable on a real production database —
  // it creates demo users. Normal path is `npm run db:seed` run manually.
  if (process.env.SEED_ON_BOOT === "true") {
    const { seedAll } = await import("./db/seed.js");
    console.log("WARNING: SEED_ON_BOOT=true — seeding demo/base data.");
    await seedAll();
  }
  app.listen(env.port, () => {
    console.log(`Server running on http://localhost:${env.port}`);
    if (env.allowInMemoryDb) {
      console.log("WARNING: ALLOW_INMEMORY_DB=true — ephemeral in-memory DB (test/demo only).");
    }
  });
}

start().catch((e) => {
  console.error("Failed to start server:", e);
  process.exit(1);
});
