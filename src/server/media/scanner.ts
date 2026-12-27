import "server-only";
import { spawn } from "node:child_process";
import { DomainError } from "../errors";
import { isAbsolute, normalize } from "node:path";
const unavailableMessage =
  "Pemeriksaan keamanan berkas belum tersedia. Coba kembali setelah pengelola menyiapkannya.";
type Scanner = (path: string) => Promise<number>;
const nativeScanner = (path: string, recursive = false): Promise<number> =>
  new Promise((resolve, reject) => {
    const database = process.env.MEDIA_SCANNER_DATABASE;
    if (database && !isAbsolute(database)) {
      reject(new DomainError("SCANNER_UNAVAILABLE", 503, unavailableMessage));
      return;
    }
    // The scanner is an operator-provided executable outside the standalone
    // bundle. Do not trace its environment-derived path into the application.
    const child = spawn(
      /* turbopackIgnore: true */
      process.env.MEDIA_SCANNER || "clamscan",
      [
        "--no-summary",
        "--infected",
        ...(recursive ? ["--recursive"] : []),
        ...(database ? ["--database", normalize(database)] : []),
        "--",
        path,
      ],
      { stdio: "ignore", shell: false, windowsHide: true },
    );
    const timeout = setTimeout(
      () => {
        child.kill();
        reject(new DomainError("SCANNER_UNAVAILABLE", 503, unavailableMessage));
      },
      // clamscan on-demand memuat database signature setiap kali dipanggil
      // (RAM memuncak sementara, tanpa daemon 24/7) — beri waktu cukup.
      recursive ? 300000 : 120000,
    );
    child.once("error", () => {
      clearTimeout(timeout);
      reject(new DomainError("SCANNER_UNAVAILABLE", 503, unavailableMessage));
    });
    child.once("exit", (code) => {
      clearTimeout(timeout);
      resolve(code ?? 2);
    });
  });
export async function scanMedia(path: string, scanner: Scanner = nativeScanner) {
  const code = await scanner(path);
  if (code === 1)
    throw new DomainError("MALWARE_DETECTED", 400, "Berkas ditolak oleh pemeriksaan keamanan.");
  if (code !== 0) throw new DomainError("SCANNER_UNAVAILABLE", 503, unavailableMessage);
}
export async function scanMediaDirectory(path: string) {
  await scanMedia(path, (target) => nativeScanner(target, true));
}
// Adapter pemindaian untuk byte di memori (jalur Blob/Vercel, tidak ada
// berkas karantina lokal). Urutan prioritas:
// 1. SCAN_API_URL (+ SCAN_API_KEY): POST application/octet-stream,
//    respons JSON { "clean": true|false } (atau { "result": "clean"|"infected" }).
// 2. Binary lokal MEDIA_SCANNER/clamscan lewat berkas sementara — hanya
//    di luar Vercel, atau bila MEDIA_SCANNER diatur eksplisit.
// 3. Selain itu FAIL CLOSED 503: berkas mentah tidak pernah di-decode
//    sebelum lolos pemindaian, dan standar tidak diturunkan diam-diam.
export async function scanMediaBytes(bytes: Buffer): Promise<void> {
  const apiUrl = process.env.SCAN_API_URL;
  if (apiUrl) {
    let response: Response;
    try {
      response = await fetch(apiUrl, {
        method: "POST",
        headers: {
          "content-type": "application/octet-stream",
          ...(process.env.SCAN_API_KEY
            ? { authorization: `Bearer ${process.env.SCAN_API_KEY}` }
            : {}),
        },
        body: new Uint8Array(bytes),
        signal: AbortSignal.timeout(120000),
      });
    } catch {
      throw new DomainError("SCANNER_UNAVAILABLE", 503, unavailableMessage);
    }
    if (!response.ok) throw new DomainError("SCANNER_UNAVAILABLE", 503, unavailableMessage);
    const data = (await response.json().catch(() => null)) as {
      clean?: unknown;
      result?: unknown;
    } | null;
    const clean = data?.clean === true || data?.result === "clean";
    const infected = data?.clean === false || data?.result === "infected";
    if (infected)
      throw new DomainError("MALWARE_DETECTED", 400, "Berkas ditolak oleh pemeriksaan keamanan.");
    if (!clean) throw new DomainError("SCANNER_UNAVAILABLE", 503, unavailableMessage);
    return;
  }
  if (process.env.VERCEL && !process.env.MEDIA_SCANNER)
    throw new DomainError("SCANNER_UNAVAILABLE", 503, unavailableMessage);
  const { mkdtemp, writeFile, rm } = await import("node:fs/promises");
  const { tmpdir } = await import("node:os");
  const { join } = await import("node:path");
  const dir = await mkdtemp(join(tmpdir(), "wapala-scan-"));
  try {
    const path = join(dir, "quarantine.bin");
    await writeFile(path, bytes, { mode: 0o600 });
    await scanMedia(path);
  } finally {
    await rm(dir, { recursive: true, force: true }).catch(() => {});
  }
}
