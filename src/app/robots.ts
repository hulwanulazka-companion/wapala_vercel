import type { MetadataRoute } from "next";

const base = (
  process.env.APP_URL ||
  process.env.NEXT_PUBLIC_SITE_URL ||
  "https://wapala-vercel.vercel.app"
).replace(/\/$/, "");

export default function robots(): MetadataRoute.Robots {
  return {
    rules: {
      userAgent: "*",
      allow: "/",
      disallow: ["/admin", "/wapala", "/api/"],
    },
    sitemap: `${base}/sitemap.xml`,
  };
}
