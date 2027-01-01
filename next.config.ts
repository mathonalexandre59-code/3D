import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  poweredByHeader: false,
  // Un projet restauré depuis une sauvegarde peut dépasser la limite courante de 1 Mo.
  experimental: { serverActions: { bodySizeLimit: "4mb" } },
  // Lus pendant l'exécution (`src/server/market/files.ts`) : la compilation ne peut pas le deviner.
  outputFileTracingIncludes: { "/*": ["./data/market/**/*.json"] },
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
  async headers() {
    return [
      {
        source: "/:path*",
        headers: [
          { key: "Content-Security-Policy", value: "frame-ancestors 'none'; base-uri 'self'; object-src 'none'" },
          { key: "X-Frame-Options", value: "DENY" },
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
          { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=()" },
        ],
      },
      // Meubles et matières : gardés une journée par le navigateur, puis vérifiés en arrière-plan.
      { source: "/interior/:path*", headers: [{ key: "Cache-Control", value: "public, max-age=86400, stale-while-revalidate=604800" }] },
    ];
  },
};

export default nextConfig;
