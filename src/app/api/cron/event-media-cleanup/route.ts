import { cleanupEventUploads } from "@/server/media/event-upload";
import { runCronJob } from "@/server/http/cron";
export const runtime = "nodejs";
export const dynamic = "force-dynamic";
// Pengganti script media:cleanup-events di VPS. Selama media masih di
// filesystem lokal (MEDIA_ROOT) dan belum pindah ke Vercel Blob, di Vercel
// pekerjaan ini dilewati dengan jujur, bukan gagal diam-diam.
export function GET(request: Request) {
  return runCronJob(request, async () => {
    if (!process.env.MEDIA_ROOT)
      return { skipped: "MEDIA_ROOT belum diatur (media Blob belum diadaptasi)" };
    return { removedExpiredUnboundEventUploads: await cleanupEventUploads() };
  });
}
