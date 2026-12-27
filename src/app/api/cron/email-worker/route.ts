import { getConfig } from "@/server/config";
import { createMailTransport } from "@/server/email/transport";
import { deliverOutbox } from "@/server/email/worker";
import { runCronJob } from "@/server/http/cron";
export const runtime = "nodejs";
export const dynamic = "force-dynamic";
// Pengganti systemd timer email:worker di VPS. Mode disabled = lewati,
// bukan error, sama seperti timer yang tidak diaktifkan di VPS.
export function GET(request: Request) {
  return runCronJob(request, async () => {
    if (getConfig().emailMode === "disabled") return { skipped: "EMAIL_MODE=disabled" };
    return { result: await deliverOutbox(createMailTransport()) };
  });
}
