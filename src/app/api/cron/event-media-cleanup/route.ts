import { cleanupOrphanBlobs } from "@/server/media/blob-cleanup";
import { blobConfigured } from "@/server/media/blob-store";
import { cleanupEventUploads } from "@/server/media/event-upload";
import { runCronJob } from "@/server/http/cron";
export const runtime = "nodejs";
export const dynamic = "force-dynamic";
// Pembersihan harian media:
// 1. Baris Media event-upload yang tak terikat (dan blob/filesystem-nya)
// 2. Blob sementara Vercel Blob: karantina upload yang gagal, export admin
//    kedaluwarsa, dan blob media yatim tanpa baris Media.
export function GET(request: Request) {
  return runCronJob(request, async () => {
    if (!process.env.MEDIA_ROOT && !blobConfigured())
      return { skipped: "MEDIA_ROOT dan Vercel Blob belum diatur" };
    const removedExpiredUnboundEventUploads = await cleanupEventUploads();
    const blobs = await cleanupOrphanBlobs();
    return { removedExpiredUnboundEventUploads, blobs };
  });
}
