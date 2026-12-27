import "server-only";
import { getDb } from "./db";
// Prune berkala data keamanan/sesi yang kedaluwarsa. Berdiri sendiri —
// TIDAK bergantung pada EMAIL_MODE (cleanup lama tergantung worker email
// dan tidak pernah jalan pada mode disabled).
// Dipakai scripts/maintenance-prune.ts (systemd) dan route cron Vercel.
export async function pruneExpired(now = new Date()) {
  const db = getDb(),
    dayAgo = new Date(now.getTime() - 86400000),
    weekAgo = new Date(now.getTime() - 7 * 86400000);
  const throttle = await db.securityThrottle.deleteMany({
    where: { expiresAt: { lt: dayAgo } },
  });
  const sessions = await db.session.deleteMany({
    where: { OR: [{ expiresAt: { lt: now } }, { revokedAt: { lt: weekAgo } }] },
  });
  const resetTokens = await db.passwordResetToken.deleteMany({
    where: { OR: [{ expiresAt: { lt: now } }, { usedAt: { lt: dayAgo } }] },
  });
  const outbox = await db.emailOutbox.updateMany({
    where: { payload: { not: null }, expiresAt: { lte: now } },
    data: { payload: null, lastError: "EXPIRED" },
  });
  return {
    securityThrottle: throttle.count,
    sessions: sessions.count,
    passwordResetTokens: resetTokens.count,
    outboxExpired: outbox.count,
  };
}
