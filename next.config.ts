import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // QuotePair is a client-rendered, local-first app (IndexedDB) with POST-only
  // API routes. It has nothing to prerender per-request, so Cache Components
  // and Partial Prefetching are left off: they only add Suspense requirements
  // around dynamic route params.
};

export default nextConfig;
