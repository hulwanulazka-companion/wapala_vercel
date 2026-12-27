import "server-only";
import { timingSafeEqual } from "node:crypto";
// Vercel Cron sends `Authorization: Bearer $CRON_SECRET`. Without a secret
// configured the job must not run at all (503), never open.
export function cronGuard(request: Request): Response | null {
  const secret = process.env.CRON_SECRET;
  if (!secret)
    return Response.json({ ok: false, error: "CRON_SECRET belum diatur." }, { status: 503 });
  const header = request.headers.get("authorization") || "";
  const expected = Buffer.from(`Bearer ${secret}`),
    actual = Buffer.from(header);
  if (actual.length !== expected.length || !timingSafeEqual(actual, expected))
    return Response.json({ ok: false, error: "Tidak berwenang." }, { status: 401 });
  return null;
}
export async function runCronJob(
  request: Request,
  job: () => Promise<Record<string, unknown>>,
): Promise<Response> {
  const denied = cronGuard(request);
  if (denied) return denied;
  try {
    return Response.json({ ok: true, ...(await job()) });
  } catch {
    // Detail sensitif tidak ditampilkan, sama seperti script CLI-nya.
    return Response.json({ ok: false, error: "Pekerjaan cron gagal." }, { status: 500 });
  }
}
