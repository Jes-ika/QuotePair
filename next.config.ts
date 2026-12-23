import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // QuotePair is a client-rendered, local-first app (IndexedDB) with POST-only
  // API routes. It has nothing to prerender per request, so Cache Components
  // and Partial Prefetching are left off: they only add Suspense requirements
  // around dynamic route params.
  turbopack: {
    // Tailwind v4 runs as a Turbopack loader (there is no postcss.config).
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
