import { handleUpload, type HandleUploadBody } from "@vercel/blob/client";
import { route, authenticated, jsonResponse } from "@/server/http/auth-handler";
import { requirePermission } from "@/server/auth/policy";
import { purposeSchema, mediaWritePermission } from "@/server/media/storage";
import { blobConfigured } from "@/server/media/blob-store";
import { MAX_VIDEO_BYTES } from "@/server/media/validation";
import { DomainError } from "@/server/errors";
export const runtime = "nodejs";
export const dynamic = "force-dynamic";
// Token upload langsung browser -> Vercel Blob (karantina), melewati
// batas body function 4,5 MB untuk video/buku 50 MB. Berkas karantina
// belum terdaftar sebagai media; /finalize yang memindai + mendaftarkan.
export function POST(request: Request) {
  return route(request, async () => {
    if (!blobConfigured())
      throw new DomainError("MEDIA_STORAGE_UNAVAILABLE", 503, "Vercel Blob belum terhubung.");
    const body = (await request.json()) as HandleUploadBody;
    const result = await handleUpload({
      body,
      request,
      onBeforeGenerateToken: async (pathname, clientPayload) => {
        const { principal } = await authenticated(request);
        const purpose = purposeSchema.parse(JSON.parse(clientPayload || "{}").purpose);
        requirePermission(principal, mediaWritePermission(purpose));
        if (!/^quarantine\/[a-f0-9-]{36}\.bin$/.test(pathname))
          throw new DomainError("INVALID_INPUT", 400);
        return {
          allowedContentTypes: ["image/*", "video/*", "application/pdf", "application/epub+zip"],
          maximumSizeInBytes:
            purpose === "book" || purpose === "content-video" ? MAX_VIDEO_BYTES : 5 * 1024 * 1024,
          addRandomSuffix: false,
          tokenPayload: JSON.stringify({ purpose, userId: principal.userId }),
        };
      },
      onUploadCompleted: async () => {},
    });
    return jsonResponse(result);
  });
}
