import type { NextConfig } from 'next';

const nextConfig: NextConfig = {
  reactStrictMode: true,
  // Các package nội bộ xuất mã nguồn TypeScript, Next sẽ biên dịch chúng
  transpilePackages: ['@gg-meet/ui-web', '@gg-meet/meeting-core', '@gg-meet/api-client'],
};

export default nextConfig;
