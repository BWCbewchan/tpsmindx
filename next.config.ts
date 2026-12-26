import type { NextConfig } from "next";

process.env.BASELINE_BROWSER_MAPPING_IGNORE_OLD_DATA ??= 'true';
process.env.BROWSERSLIST_IGNORE_OLD_DATA ??= 'true';

const isProduction = process.env.NODE_ENV === 'production';
const buildWorkerCount = Math.max(
  1,
  Number.parseInt(process.env.NEXT_BUILD_CPUS || '2', 10) || 2,
);

const scriptSrc = [
  "'self'",
  "'unsafe-inline'",
  ...(isProduction ? [] : ["'unsafe-eval'"]),
];


const contentSecurityPolicy = [
  "default-src 'self'",
  "base-uri 'self'",
  "frame-ancestors 'self'",
  "object-src 'none'",
  `script-src ${scriptSrc.join(' ')}`,
  "script-src-attr 'none'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob: https:",
  "font-src 'self' data: https:",
  "connect-src 'self' https: wss:",
  "frame-src 'self' https:",
  "media-src 'self' blob: https:",
  "form-action 'self'",
  ...(isProduction ? ["upgrade-insecure-requests"] : []),
].join('; ');

const securityHeaders = [
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "X-Frame-Options", value: "SAMEORIGIN" },
  { key: "X-XSS-Protection", value: "1; mode=block" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "Content-Security-Policy", value: contentSecurityPolicy },
  {
    key: "Permissions-Policy",
    value: "camera=(), microphone=(), geolocation=()",
  },
];

const nextConfig: NextConfig = {
  poweredByHeader: false,
  async redirects() {
    return [
      {
        source: '/admin/page1',
        destination: '/admin/ho-so-giao-vien',
        permanent: false,
      },
      {
        source: '/',
        missing: [
          {
            type: 'host',
            value: 'student\\..*',
          },
        ],
        destination: '/login',
        permanent: false,
      },
    ];
  },

  async headers() {
    return [
      {
        source: "/:path*",
        headers: [
          ...securityHeaders,
          ...(process.env.NODE_ENV === "production"
            ? ([
                {
                  key: "Strict-Transport-Security",
                  value: "max-age=31536000; includeSubDomains",
                },
              ] as const)
            : []),
        ],
      },
      {
        source: "/hoc-vien/scratch/editor.html",
        headers: [{
          key: "Content-Security-Policy",
          value: contentSecurityPolicy
            .replace("script-src ", "script-src https://unpkg.com ")
            .replace("object-src 'none'", "object-src 'none'; worker-src 'self' blob:")
            .replace("frame-src 'self' https:", "frame-src 'self' blob:"),
        }],
      },
      // File tĩnh trong /public không có hash: trình duyệt cache 1 ngày, CDN cache lâu
      // (Vercel xóa CDN cache mỗi lần deploy) → giảm request lặp khi đông người dùng.
      ...[
        "/images/:path*",
        "/communications/:path*",
        "/email/:path*",
        "/favicon.svg",
        "/icon-:size.png",
        "/:file(logo|logo_white|x_white|file|globe|window|next|vercel).svg",
      ].map((source) => ({
        source,
        headers: [
          {
            key: "Cache-Control",
            value: "public, max-age=86400, s-maxage=31536000, stale-while-revalidate=604800",
          },
        ],
      })),
      {
        source: "/mascot/:path*",
        headers: [
          {
            key: "Cache-Control",
            value: "public, max-age=31536000, immutable",
          },
        ],
      },
    ];
  },

  experimental: {
    cpus: buildWorkerCount,
    staticGenerationMaxConcurrency: 2,
    webpackBuildWorker: false,
    serverSourceMaps: false,
    proxyClientMaxBodySize: "512mb",
  },
  serverExternalPackages: ['ffprobe-static'],
  outputFileTracingIncludes: {
    '/api/hr/new-candidates/*/email': ['./public/email/mindx-logo-ai-transparent.png'],
    '/api/hr/new-candidates/standalone-email': ['./public/email/mindx-logo-ai-transparent.png'],
  },

  images: {
    localPatterns: [
      {
        pathname: '/api/storage-image',
      },
    ],
    remotePatterns: [
      {
        protocol: 'https',
        hostname: 'images.unsplash.com',
      },
      {
        protocol: 'https',
        hostname: 'i.pinimg.com',
      },
      {
        protocol: 'https',
        hostname: 'res.cloudinary.com',
      },
      {
        protocol: 'https',
        hostname: '*.supabase.co',
      },
    ],
  },
};

export default nextConfig;
