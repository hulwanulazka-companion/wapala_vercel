import "server-only";
import { isAbsolute, resolve, relative } from "node:path";
import { DomainError } from "../errors";
export function mediaPath(
  root: string,
  id: string,
  extension: "webp" | "pdf" | "epub" | "mp4" | "mov" | "webm" | "mkv",
) {
  if (
    !isAbsolute(root) ||
    !/^[a-f0-9]{8}-[a-f0-9]{4}-[1-8][a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/.test(id) ||
    !["webp", "pdf", "epub", "mp4", "mov", "webm", "mkv"].includes(extension)
  )
    throw new Error("Invalid media storage path");
  const target = resolve(root, id.slice(0, 2), id + "." + extension);
  const fromRoot = relative(resolve(root), target);
  if (!fromRoot || fromRoot.startsWith("..") || isAbsolute(fromRoot))
    throw new Error("Invalid media storage path");
  return target;
}
export function mediaRoot() {
  if (!process.env.MEDIA_ROOT || !isAbsolute(process.env.MEDIA_ROOT))
    throw new DomainError(
      "MEDIA_STORAGE_UNAVAILABLE",
      503,
      "Penyimpanan media belum disiapkan. Hubungkan Vercel Blob store (docs/VERCEL.md).",
    );
  return resolve(process.env.MEDIA_ROOT);
}
