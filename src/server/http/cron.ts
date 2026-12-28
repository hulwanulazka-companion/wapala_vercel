import "server-only";
import { timingSafeEqual } from "node:crypto";
// Vercel Cron sends `Authorization: Bearer $CRON_SECRET`. Without a secret
// configured the job must not run at all, never open. The public response is
// the same generic 401 as a wrong secret so callers cannot probe whether the
// secret is configured; the detail goes to the server log only.
export function cronGuard(request: Request): Response | null {
  const secret = process.env.CRON_SECRET;
  if (!secret) {
    console.error(JSON.stringify({ event: "cron_secret_missing" }));
    return Response.json({ ok: false, error: "Tidak berwenang." }, { status: 401 });
  }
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
