import { pruneExpired } from "@/server/maintenance";
import { runCronJob } from "@/server/http/cron";
export const runtime = "nodejs";
export const dynamic = "force-dynamic";
// Pengganti systemd timer harian maintenance:prune di VPS.
export function GET(request: Request) {
  return runCronJob(request, async () => ({
    event: "maintenance_prune",
    ...(await pruneExpired()),
  }));
}
