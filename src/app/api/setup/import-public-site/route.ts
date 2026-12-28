import { z } from "zod";
import { setupGuard } from "@/server/http/cron";
import { DomainError } from "@/server/errors";
import { importPublicSiteRemote } from "@/server/domains/public-site-import-remote";
export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 300;
// Pengganti CLI import:public-site di Vercel (tidak ada shell).
// Terproteksi SETUP_SECRET (fallback CRON_SECRET) seperti bootstrap/recover.
// Body: { apply?: boolean, cursor?: string, limit?: number }
// Default dry-run (tanpa menulis). Panggil berulang dengan nextCursor
// sampai null. Apply memerlukan penyimpanan media (Vercel Blob) yang siap.
const bodySchema = z.object({
  apply: z.boolean().optional(),
  cursor: z.string().regex(/^\d+$/).optional(),
  limit: z.number().int().min(1).max(10).optional(),
});
export async function POST(request: Request) {
  const denied = setupGuard(request);
  if (denied) return denied;
  const parsed = bodySchema.safeParse(await request.json().catch(() => ({})));
  if (!parsed.success)
    return Response.json(
      { ok: false, error: "Body tidak valid." },
      { status: 400, headers: { "cache-control": "no-store" } },
    );
  try {
    const report = await importPublicSiteRemote(parsed.data);
    return Response.json({ ok: true, ...report }, { headers: { "cache-control": "no-store" } });
  } catch (e) {
    if (e instanceof DomainError)
      return Response.json(
        { ok: false, error: e.message },
        { status: e.status, headers: { "cache-control": "no-store" } },
      );
    return Response.json(
      { ok: false, error: "Import gagal." },
      { status: 500, headers: { "cache-control": "no-store" } },
    );
  }
}
