import type { NextConfig } from "next";
const config: NextConfig = {
  distDir: process.env.WAPALA_TEST_HTTP === "1" ? ".next-http-test" : ".next",
  output: "standalone",
  poweredByHeader: false,
  // Paket aset import (152 MB) diambil endpoint import dari raw GitHub;
  // jangan pernah ikut ter-trace ke bundle function.
  outputFileTracingExcludes: { "*": ["./import-packages/**"] },
  devIndicators: false,
  turbopack: {
    // Keep nested release-extraction checks and deployment builds scoped to
    // their own package lockfile rather than a parent workspace.
    root: process.cwd(),
    // unzipper 0.12.5 (dipakai exceljs) me-require @aws-sdk/client-s3 secara
    // malas untuk sumber S3; aplikasi hanya memakai buffer/stream lokal.
    resolveAlias: {
      "@aws-sdk/client-s3": "./src/lib/unzipper-s3-shim.ts",
    },
  },
  async headers() {
    return [
      {
        source: "/:path*",
        headers: [
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "X-Frame-Options", value: "DENY" },
          { key: "Referrer-Policy", value: "no-referrer" },
          {
            key: "Permissions-Policy",
            value: "camera=(), microphone=(), geolocation=()",
          },
          ...(process.env.NODE_ENV === "production"
            ? [{ key: "Strict-Transport-Security", value: "max-age=31536000; includeSubDomains" }]
            : []),
        ],
      },
    ];
  },
};
export default config;
