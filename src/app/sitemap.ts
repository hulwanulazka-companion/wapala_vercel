import type { MetadataRoute } from "next";

const base = (
  process.env.APP_URL ||
  process.env.NEXT_PUBLIC_SITE_URL ||
  "https://wapala-vercel.vercel.app"
).replace(/\/$/, "");

// Halaman publik statis; halaman dinamis (album/artikel per slug) tidak
// didaftarkan di sini agar sitemap tidak bergantung pada database.
const paths = [
  "/",
  "/profil",
  "/divisi",
  "/berita",
  "/galeri",
  "/buku",
  "/kontak",
  "/peminjaman",
  "/donasi",
  "/event",
  "/privasi",
];

export default function sitemap(): MetadataRoute.Sitemap {
  return paths.map((path) => ({ url: `${base}${path}` }));
}
