import { z } from "zod";
import { route, authenticated } from "@/server/http/auth-handler";
import { getMediaBlobBytes } from "@/server/media/blob-store";
import { DomainError } from "@/server/errors";
export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 300;
// Unduh export besar yang disimpan di Blob; izin sama seperti export-nya.
export function GET(request: Request) {
  return route(request, async () => {
    const q = new URL(request.url).searchParams;
    const kind = z.enum(["members", "inventory", "archives"]).parse(q.get("kind"));
    const format = z.enum(["xlsx", "pdf"]).parse(q.get("format") || "xlsx");
    const pathname = z
      .string()
      .regex(
        new RegExp(
          "^exports/" +
            kind +
            "/[a-f0-9]{8}-[a-f0-9]{4}-[1-8][a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}\\." +
            format +
            "$",
        ),
      )
      .parse(q.get("pathname"));
    await authenticated(
      request,
      kind === "members"
        ? "members:read"
        : kind === "inventory"
          ? "inventory:write"
          : "users:write",
    );
    const bytes = await getMediaBlobBytes(pathname);
    if (!bytes) throw new DomainError("NOT_FOUND", 404);
    return new Response(new Uint8Array(bytes), {
      headers: {
        "Content-Type":
          format === "pdf"
            ? "application/pdf"
            : "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        "Content-Disposition": `attachment; filename="${kind}.${format}"`,
        "Cache-Control": "private, no-store",
        "X-Content-Type-Options": "nosniff",
      },
    });
  });
}
