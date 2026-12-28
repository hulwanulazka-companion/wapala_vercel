import "server-only";
import { after } from "next/server";
import { z } from "zod";
import type { Prisma } from "../../generated/prisma/client";
import { getConfig } from "../config";
import { encryptPayload } from "./encryption";
export const envelopeSchema = z
  .object({
    to: z.email(),
    subject: z
      .string()
      .max(200)
      .regex(/^[^\r\n]+$/),
    text: z.string().max(20000),
  })
  .strict();
export type MailEnvelope = z.infer<typeof envelopeSchema>;
export interface MailTransport {
  send(envelope: MailEnvelope, idempotencyKey: string): Promise<void>;
}
export async function enqueueEmail(
  tx: Prisma.TransactionClient,
  envelope: MailEnvelope,
  expiresAt: Date,
) {
  if (getConfig().emailMode === "disabled") return null;
  const validated = envelopeSchema.parse(envelope);
  return tx.emailOutbox.create({
    data: {
      payload: encryptPayload(JSON.stringify(validated), getConfig().securityKey),
      expiresAt,
    },
  });
}
// Best-effort immediate delivery after enqueue, so email does not wait for the
// daily cron. The outbox row stays the source of truth: the worker claims rows
// with the same lease semantics as cron (no double-send), marks delivered on
// success, and leaves failures pending with backoff for the cron retry.
// Never throws into the user request.
export async function flushOutboxBestEffort(
  deliver: () => Promise<unknown> = async () => {
    const [{ deliverOutbox }, { createMailTransport }] = await Promise.all([
      import("./worker"),
      import("./transport"),
    ]);
    return deliverOutbox(createMailTransport(), 5);
  },
): Promise<boolean> {
  try {
    await deliver();
    return true;
  } catch {
    return false;
  }
}
// Schedule the flush after the response is sent (Next.js `after`), so SMTP
// latency/failure never delays or fails the request (e.g. forgot-password
// stays indistinguishable). Outside a request scope, run it detached.
export function scheduleOutboxDelivery(): boolean {
  if (getConfig().emailMode === "disabled") return false;
  try {
    after(() => flushOutboxBestEffort());
  } catch {
    void flushOutboxBestEffort();
  }
  return true;
}
