import type { NextConfig } from 'next';

/**
 * Địa chỉ api mà server web chuyển tiếp tới (không lộ ra trình duyệt).
 * Trên Railway đặt API_INTERNAL_URL=http://<tên-service-api>.railway.internal:<PORT>
 */
const apiInternalUrl = (process.env.API_INTERNAL_URL ?? 'http://localhost:4000').replace(/\/+$/, '');

const nextConfig: NextConfig = {
  reactStrictMode: true,
  // Các package nội bộ xuất mã nguồn TypeScript, Next sẽ biên dịch chúng
  transpilePackages: ['@gg-meet/ui-web', '@gg-meet/meeting-core', '@gg-meet/api-client'],
  // Trình duyệt chỉ gọi /api trên cùng domain với web, nên cookie đăng nhập
  // thuộc domain web (proxy.ts đọc được) và không cần CORS
  async rewrites() {
    return [{ source: '/api/:path*', destination: `${apiInternalUrl}/api/:path*` }];
  },
};

export default nextConfig;
