import "dotenv/config";
import { pruneExpired } from "../src/server/maintenance";
import { getDb } from "../src/server/db";
// Prune berkala data keamanan/sesi yang kedaluwarsa (cron Vercel / lokal).
// Logika bersama dengan route cron Vercel ada di src/server/maintenance.ts.
pruneExpired()
  .then((result) => console.log(JSON.stringify({ event: "maintenance_prune", ...result })))
  .catch((e) => {
    console.error(
      JSON.stringify({
        event: "maintenance_prune_failed",
        message: e instanceof Error ? e.message : String(e),
      }),
    );
    process.exitCode = 1;
  })
  .finally(() => getDb().$disconnect());
