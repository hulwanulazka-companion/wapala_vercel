import { z } from "zod";
import { route, authenticated, jsonResponse } from "@/server/http/auth-handler";
import { requirePermission } from "@/server/auth/policy";
import { registerMedia, purposeSchema, mediaWritePermission } from "@/server/media/storage";
import { blobConfigured, getMediaBlobBytes, deleteMediaBlob } from "@/server/media/blob-store";
import { takeThrottle } from "@/server/security/throttle";
import { DomainError } from "@/server/errors";
export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 300;
// Selesaikan upload langsung: ambil berkas karantina dari Blob, lalu
// jalur registerMedia yang sama (pindai mentah -> sanitasi -> simpan
// final -> baris DB). Karantina selalu dibersihkan.
export function POST(request: Request) {
  return route(request, async (ctx) => {
    if (!blobConfigured())
      throw new DomainError("MEDIA_STORAGE_UNAVAILABLE", 503, "Vercel Blob belum terhubung.");
    const { principal } = await authenticated(request);
    const input = z
      .object({
        pathname: z.string().regex(/^quarantine\/[a-f0-9-]{36}\.bin$/),
        purpose: purposeSchema,
        mime: z.string().min(1).max(200),
      })
      .parse(await request.json());
    requirePermission(principal, mediaWritePermission(input.purpose));
    await takeThrottle("admin-upload:" + principal.userId, 20, 3600000);
    try {
      const bytes = await getMediaBlobBytes(input.pathname);
      if (!bytes) throw new DomainError("NOT_FOUND", 404, "Berkas karantina tidak ditemukan.");
      return jsonResponse(
        await registerMedia(principal, { bytes, mime: input.mime, purpose: input.purpose }, ctx),
        201,
      );
    } finally {
      await deleteMediaBlob(input.pathname);
    }
  });
}
