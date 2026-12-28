import { pruneExpired } from "@/server/maintenance";
import { runCronJob } from "@/server/http/cron";
export const runtime = "nodejs";
export const dynamic = "force-dynamic";
// Dijalankan oleh Vercel Cron (jadwal di vercel.json).
export function GET(request: Request) {
  return runCronJob(request, async () => ({
    event: "maintenance_prune",
    ...(await pruneExpired()),
  }));
}
