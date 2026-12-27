import { markOverdueLoans } from "@/server/domains/loan-overdue";
import { runCronJob } from "@/server/http/cron";
export const runtime = "nodejs";
export const dynamic = "force-dynamic";
// Pengganti script loans:overdue berkala di VPS.
export function GET(request: Request) {
  return runCronJob(request, async () => ({ result: await markOverdueLoans() }));
}
