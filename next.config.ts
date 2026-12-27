import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Solo la app de Typis puede mostrar Money Flow dentro de su página
  async headers() {
    return [{
      source: '/:path*',
      headers: [{ key: 'Content-Security-Policy', value: "frame-ancestors 'self' https://typis-app-production.up.railway.app" }],
    }]
  },
};

export default nextConfig;
