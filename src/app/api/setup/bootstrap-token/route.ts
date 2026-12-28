import { randomUUID } from "node:crypto";
import { createBootstrapToken } from "@/server/auth/bootstrap";
import { setupGuard } from "@/server/http/cron";
import { DomainError } from "@/server/errors";
export const runtime = "nodejs";
export const dynamic = "force-dynamic";
// Pengganti CLI auth:bootstrap-token di Vercel (tidak ada shell).
// Terproteksi SETUP_SECRET (fallback CRON_SECRET); token hanya bisa dibuat selama
// setup belum selesai (createBootstrapToken menolak SETUP_CLOSED),
// sekali tampil, berlaku 30 menit — sama persis seperti CLI.
export async function POST(request: Request) {
  const denied = setupGuard(request);
  if (denied) return denied;
  try {
    const result = await createBootstrapToken({
      ipDigest: "server-operator",
      userAgent: "bootstrap-vercel",
      requestId: randomUUID(),
    });
    return Response.json(
      { ok: true, token: result.token, expiresInMinutes: 30 },
      { headers: { "cache-control": "no-store" } },
    );
  } catch (e) {
    if (e instanceof DomainError && e.code === "SETUP_CLOSED")
      return Response.json(
        { ok: false, error: "Setup sudah ditutup; token tidak dapat dibuat." },
        { status: 409, headers: { "cache-control": "no-store" } },
      );
    return Response.json(
      { ok: false, error: "Token tidak dapat dibuat." },
      { status: 500, headers: { "cache-control": "no-store" } },
    );
  }
}
