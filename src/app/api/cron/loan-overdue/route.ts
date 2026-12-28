import { markOverdueLoans } from "@/server/domains/loan-overdue";
import { runCronJob } from "@/server/http/cron";
export const runtime = "nodejs";
export const dynamic = "force-dynamic";
// Dijalankan oleh Vercel Cron (jadwal di vercel.json).
export function GET(request: Request) {
  return runCronJob(request, async () => ({ result: await markOverdueLoans() }));
}
