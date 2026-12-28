"use client";
import type { ImportIssue } from "@/lib/backend-import";
export class BackendApiError extends Error {
  constructor(
    message: string,
    public issues: ImportIssue[] = [],
  ) {
    super(message);
    this.name = "BackendApiError";
  }
}
export async function backendApi<T>(
  path: string,
  csrfToken: string,
  body?: unknown,
  method = "POST",
): Promise<T> {
  const response = await fetch(path, {
    method: body === undefined ? "GET" : method,
    credentials: "same-origin",
    cache: "no-store",
    headers:
      body === undefined ? {} : { "content-type": "application/json", "x-csrf-token": csrfToken },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  const data = await response.json();
  if (!response.ok)
    throw new BackendApiError(
      data.error || "Permintaan tidak dapat diproses. Coba kembali.",
      Array.isArray(data.issues)
        ? data.issues.filter(
            (issue: ImportIssue) =>
              Number.isInteger(issue.row) &&
              typeof issue.field === "string" &&
              typeof issue.message === "string",
          )
        : [],
    );
  return data as T;
}
export async function uploadMedia(file: File, purpose: string, csrfToken: string) {
  return (await uploadMediaDetails(file, purpose, csrfToken)).url;
}
export async function uploadMediaDetails(
  file: File,
  purpose: string,
  csrfToken: string,
): Promise<{ url: string; width: number | null; height: number | null }> {
  // Di Vercel: upload langsung ke Blob karantina (melewati batas body
  // function), lalu finalize di server. Bila Blob belum terhubung,
  // jatuh kembali ke multipart lama (jalur lokal/self-host) apa adanya.
  let finalizeAttempted = false;
  try {
    const { upload } = await import("@vercel/blob/client");
    const pathname = `quarantine/${crypto.randomUUID()}.bin`;
    await upload(pathname, file, {
      access: "private",
      handleUploadUrl: "/api/admin/media/upload-token",
      clientPayload: JSON.stringify({ purpose }),
      multipart: file.size > 8 * 1024 * 1024,
      headers: { "x-csrf-token": csrfToken },
      abortSignal: AbortSignal.timeout(file.size > 8 * 1024 * 1024 ? 300000 : 60000),
    });
    finalizeAttempted = true;
    const response = await fetch("/api/admin/media/finalize", {
      method: "POST",
      credentials: "same-origin",
      headers: { "content-type": "application/json", "x-csrf-token": csrfToken },
      body: JSON.stringify({ pathname, purpose, mime: file.type }),
      signal: AbortSignal.timeout(90000),
    }).catch(() => {
      throw new Error(
        "Pemeriksaan berkas terlalu lama dan dihentikan. Coba unggah kembali beberapa saat lagi.",
      );
    });
    const data = await response.json();
    if (!response.ok) throw new Error(data.error || "Foto belum dapat diunggah.");
    return {
      url: data.url as string,
      width: typeof data.width === "number" ? data.width : null,
      height: typeof data.height === "number" ? data.height : null,
    };
  } catch (error) {
    // Fallback multipart hanya bila jalur Blob gagal SEBELUM finalize
    // (mis. Blob belum terhubung). Bila finalize sudah dicoba, server
    // sudah antre slot + memindai; mengulang lewat multipart menggandakan
    // antrean dan pemindaian sampai UI menggantung ber menit-menit.
    if (finalizeAttempted || file.size > 4 * 1024 * 1024) throw error;
  }
  const body = new FormData();
  body.set("file", file);
  body.set("purpose", purpose);
  const response = await fetch("/api/admin/media", {
    method: "POST",
    credentials: "same-origin",
    headers: { "x-csrf-token": csrfToken, "x-media-purpose": purpose },
    body,
    signal: AbortSignal.timeout(90000),
  }).catch(() => {
    throw new Error(
      "Pemeriksaan berkas terlalu lama dan dihentikan. Coba unggah kembali beberapa saat lagi.",
    );
  });
  const data = await response.json();
  if (!response.ok) throw new Error(data.error || "Foto belum dapat diunggah.");
  return {
    url: data.url as string,
    width: typeof data.width === "number" ? data.width : null,
    height: typeof data.height === "number" ? data.height : null,
  };
}
