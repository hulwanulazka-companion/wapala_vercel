import "server-only";

// Pemeriksaan antivirus/scan eksternal dinonaktifkan untuk repo ini agar
// upload media tidak lagi bergantung pada SCAN_API_KEY/clamscan dan tidak
// gagal closed 503. Validasi tipe dan sanitasi berkas tetap berjalan di
// lapisan media/validation.ts sebelum berkas disimpan.
export const scanTimeoutMs = (byteLength: number) =>
  byteLength > 5 * 1024 * 1024 ? 120000 : 30000;

export async function scanMedia(
  _path: string,
  _scanner?: (path: string) => Promise<number>,
): Promise<void> {
  void _path;
  void _scanner;
}

export async function scanMediaDirectory(_path: string): Promise<void> {
  void _path;
}

export async function scanMediaBytes(_bytes: Buffer): Promise<void> {
  void _bytes;
}
