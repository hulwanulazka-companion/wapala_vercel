import { randomUUID } from "node:crypto";
import { z } from "zod";
import { recoverSuperuser } from "@/server/auth/recovery";
import { setupGuard } from "@/server/http/cron";
export const runtime = "nodejs";
export const dynamic = "force-dynamic";
// Pengganti CLI auth:recover-superuser di Vercel (tidak ada shell).
// Terproteksi SETUP_SECRET (fallback CRON_SECRET); logika pemulihan identik CLI
// (semua sesi dicabut). Password dikirim sekali lewat HTTPS, tidak
// pernah dicatat/dikembalikan.
export async function POST(request: Request) {
  const denied = setupGuard(request);
  if (denied) return denied;
  const input = z
    .object({ password: z.string().min(1).max(500) })
    .safeParse(await request.json().catch(() => null));
  if (!input.success)
    return Response.json(
      { ok: false, error: "Password baru wajib diisi." },
      { status: 400, headers: { "cache-control": "no-store" } },
    );
  try {
    await recoverSuperuser(input.data.password, {
      ipDigest: "server-operator",
      userAgent: "recovery-vercel",
      requestId: randomUUID(),
    });
    return Response.json(
      { ok: true, message: "Akses dipulihkan. Silakan login kembali." },
      { headers: { "cache-control": "no-store" } },
    );
  } catch {
    return Response.json(
      { ok: false, error: "Pemulihan gagal." },
      { status: 500, headers: { "cache-control": "no-store" } },
    );
  }
}
