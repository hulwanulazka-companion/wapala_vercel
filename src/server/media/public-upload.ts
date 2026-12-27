import "server-only";
import { randomUUID, createHash } from "node:crypto";
import { mkdir, writeFile, unlink } from "node:fs/promises";
import { dirname } from "node:path";
import { z } from "zod";
import { getDb } from "../db";
import { getConfig } from "../config";
import { DomainError } from "../errors";
import { hmacToken } from "../security/tokens";
import { mediaRoot, mediaPath } from "./paths";
import { sanitizeImage } from "./validation";
import { scanMediaBytes } from "./scanner";
import { blobConfigured, mediaBlobPathname, putMediaBlob, deleteMediaBlob } from "./blob-store";
import { mediaSlot } from "./storage";
export const publicUploadPurposeSchema = z.enum(["applicant-photo", "donation-proof"]);
type Purpose = z.infer<typeof publicUploadPurposeSchema>;
export const publicUploadOwner = (purpose: Purpose, scope: string, owner: string) =>
  hmacToken("public-upload:" + [purpose, scope, owner].join(":"), getConfig().securityKey);
export async function registerPublicUpload(input: {
  purpose: Purpose;
  scope: string;
  owner: string;
  bytes: Buffer;
  mime: string;
}) {
  publicUploadPurposeSchema.parse(input.purpose);
  if (input.purpose === "applicant-photo") {
    const year = z.coerce.number().int().min(2004).max(2200).parse(input.scope);
    if (
      String(year) !== input.scope ||
      !(await getDb().recruitmentPeriod.findUnique({ where: { year } }))?.active
    )
      throw new DomainError("PERIOD_CLOSED", 409);
  } else {
    z.uuid().parse(input.scope);
    const campaign = await getDb().campaign.findUnique({ where: { id: input.scope } });
    const today = new Date(new Date().toISOString().slice(0, 10));
    if (
      !campaign ||
      campaign.status !== "active" ||
      (campaign.start && campaign.start > today) ||
      (campaign.end && campaign.end < today)
    )
      throw new DomainError("CAMPAIGN_CLOSED", 409);
  }
  if (!input.bytes.length || input.bytes.length > 5 * 1024 * 1024)
    throw new DomainError("MEDIA_TOO_LARGE", 413, "Berkas maksimal 5 MB.");
  return mediaSlot("public", async () => {
    const id = randomUUID();
    // Pindai byte MENTAH sebelum decode, sama seperti jalur admin.
    await scanMediaBytes(input.bytes);
    const result = await sanitizeImage(input.bytes, input.mime);
    const useBlob = blobConfigured();
    const root = useBlob ? null : mediaRoot();
    const final = root ? mediaPath(root, id, result.extension) : null;
    let written = false;
    try {
      if (useBlob)
        await putMediaBlob(mediaBlobPathname(id, result.extension), result.bytes, result.mime);
      else {
        await mkdir(dirname(final!), { recursive: true, mode: 0o700 });
        await writeFile(final!, result.bytes, { flag: "wx", mode: 0o600 });
      }
      written = true;
      await getDb().media.create({
        data: {
          id,
          purpose: input.purpose,
          visibility: "private",
          mime: result.mime,
          extension: result.extension,
          checksum: createHash("sha256").update(result.bytes).digest("hex"),
          originalHash: createHash("sha256").update(input.bytes).digest("hex"),
          size: result.bytes.length,
          width: result.width,
          height: result.height,
          ownerDigest: publicUploadOwner(input.purpose, input.scope, input.owner),
          scannedAt: new Date(),
        },
      });
      return { id, url: "/api/media/" + id };
    } catch (e) {
      if (written) {
        if (useBlob) await deleteMediaBlob(mediaBlobPathname(id, result.extension));
        else if (final) await unlink(final).catch(() => {});
      }
      throw e;
    }
  });
}
