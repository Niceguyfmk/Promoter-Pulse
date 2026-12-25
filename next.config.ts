import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  poweredByHeader: false,
  reactStrictMode: true,
  typedRoutes: true,
  images: {
    remotePatterns: [
      {
        protocol: "https",
        hostname: "*.supabase.co",
        pathname: "/storage/v1/object/**"
      }
    ]
  },
  experimental: {
    serverActions: {
      bodySizeLimit: "12mb"
    }
  },
  // Old screen addresses, still in bookmarks and installed apps.
  async redirects() {
    return ["/activities", "/places/:path*", "/reports/:path*", "/templates/:path*"].map(
      (source) => ({ source, destination: "/", permanent: false })
    );
  },
  async headers() {
    return [
      {
        source: "/(.*)",
        headers: [
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "X-Frame-Options", value: "DENY" },
          { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
          {
            key: "Permissions-Policy",
            value: "camera=(self), geolocation=(self), microphone=(self)"
          }
        ]
      }
    ];
  }
};

export default nextConfig;
