import path from 'node:path';
import { fileURLToPath } from 'node:url';

/** @type {import('next').NextConfig} */
const projectRoot = path.dirname(fileURLToPath(import.meta.url));
const isProduction = process.env.NODE_ENV === 'production';

const nextConfig = {
  // Keep `npm run dev` output separate from `npm run build` / `npm run start`.
  // A mixed `.next` cache produced stale route manifests and 404s.
  distDir: isProduction ? '.next' : '.next-dev',
  reactStrictMode: true,
  poweredByHeader: false,
  allowedDevOrigins: [
    'localhost',
    '127.0.0.1',
    '192.168.56.1',
    '192.168.100.9',
  ],
  // Pin Next's inferred workspace root to this project. A parent Desktop
  // package-lock.json must never become the application root.
  turbopack: {
    root: projectRoot,
  },
  eslint: {
    ignoreDuringBuilds: true,
  },
};

export default nextConfig;
