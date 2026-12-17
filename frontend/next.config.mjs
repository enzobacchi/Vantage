/** @type {import('next').NextConfig} */
const nextConfig = {
  // Root always goes to the marketing site. Runs at the edge before any
  // middleware/page, so this is the reliable hook for domain-level routing.
  // Production only: in dev and on Vercel previews `/` falls through to
  // app/page.tsx, which sends the visitor to /dashboard on the same host (a
  // preview must not bounce to the marketing site, whose Log in goes to prod).
  async redirects() {
    if (process.env.VERCEL_ENV !== "production") return [];
    return [
      // The www address always means the website. Other pages on it are
      // redirected in proxy.ts; "/" never gets there because these run first.
      {
        source: "/",
        has: [{ type: "host", value: "www.vantagedonorai.com" }],
        destination: "https://vantagedonorai.com/",
        permanent: true,
      },
      { source: "/", destination: "https://vantagedonorai.com/", permanent: false },
    ];
  },
  // NOTE: Security headers (CSP, HSTS, X-Frame-Options, Permissions-Policy)
  // and CSRF protection live in proxy.ts (the Next.js 16 middleware) — see
  // applySecurityHeaders(). Don't duplicate them here: two CSP sources are
  // intersected by the browser and would silently break the richer allowlist.
  typescript: {
    ignoreBuildErrors: false,
  },
  // 2. Ensure we don't have image optimization errors if you use external images
  images: {
    remotePatterns: [
      {
        protocol: 'https',
        hostname: '**', // Allow images from anywhere (e.g. Google Maps, User Avatars)
      },
    ],
  },
};

export default nextConfig;