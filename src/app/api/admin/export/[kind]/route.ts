import { route, authenticated } from "@/server/http/auth-handler";
import { exportOperational } from "@/server/domains/operational-export";
import { z } from "zod";
import { randomUUID } from "node:crypto";
import { blobConfigured, putMediaBlob } from "@/server/media/blob-store";
export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export function GET(request: Request, { params }: { params: Promise<{ kind: string }> }) {
  return route(request, async () => {
    const kind = z.enum(["members", "inventory", "archives"]).parse((await params).kind),
      q = new URL(request.url).searchParams;
    const { principal } = await authenticated(
      request,
      kind === "members"
        ? "members:read"
        : kind === "inventory"
          ? "inventory:write"
          : "users:write",
    );
    const format = z.enum(["xlsx", "pdf"]).parse(q.get("format") || "xlsx"),
      archived = z.enum(["true", "false"]).parse(q.get("archived") || "false") === "true";
    const bytes = await exportOperational(principal, kind, format, archived);
    // Respons function Vercel maks 4,5 MB: export besar disimpan private
    // di Blob, diunduh lewat route download terautentikasi yang sama.
    if (bytes.length > 4 * 1024 * 1024 && blobConfigured()) {
      const pathname = `exports/${kind}/${randomUUID()}.${format}`;
      await putMediaBlob(
        pathname,
        Buffer.from(bytes),
        format === "pdf"
          ? "application/pdf"
          : "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      );
      return Response.json(
        {
          downloadUrl:
            "/api/admin/export/download?pathname=" +
            encodeURIComponent(pathname) +
            "&kind=" +
            kind +
            "&format=" +
            format,
          bytes: bytes.length,
        },
        { headers: { "Cache-Control": "private, no-store" } },
      );
    }
    return new Response(new Uint8Array(bytes), {
      headers: {
        "Content-Type":
          format === "pdf"
            ? "application/pdf"
            : "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        "Content-Disposition": `attachment; filename="${kind}${archived ? "-arsip" : ""}.${format}"`,
        "Cache-Control": "private, no-store",
        "X-Content-Type-Options": "nosniff",
      },
    });
  });
}
