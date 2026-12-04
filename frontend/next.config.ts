import type { NextConfig } from "next";

const isProd = process.env.NODE_ENV === 'production';

// Em dev o backend serve fontes, imagens e vídeos da marca em http://localhost:4000. Sem
// liberar o localhost, os slides (iframes srcdoc herdam esta política) caem na fonte reserva.
const devHosts = isProd ? '' : ' http://localhost:* http://127.0.0.1:*';

const contentSecurityPolicy = [
  "default-src 'self'",
  `script-src 'self' 'unsafe-inline'${isProd ? '' : " 'unsafe-eval'"}`,
  "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
  `img-src 'self' data: blob: https:${devHosts}`,
  `font-src 'self' data: https://fonts.gstatic.com https:${devHosts}`,
  `media-src 'self' data: blob: https:${devHosts}`,
  "connect-src 'self' https: wss: http://localhost:* ws://localhost:* http://127.0.0.1:* ws://127.0.0.1:*",
  "frame-src 'self' blob: data:",
  "frame-ancestors 'self'",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
].join('; ');

const securityHeaders = [
  { key: 'X-Content-Type-Options', value: 'nosniff' },
  { key: 'X-Frame-Options', value: 'SAMEORIGIN' },
  { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
  { key: 'Permissions-Policy', value: 'camera=(), microphone=(), geolocation=()' },
  { key: 'Strict-Transport-Security', value: 'max-age=31536000; includeSubDomains' },
  { key: 'Content-Security-Policy', value: contentSecurityPolicy },
];

// Endereço do backend: vem só de API_URL. Aceita a raiz do host (com ou sem barra no fim) ou já com
// /api. Sem a variável, o build de produção usa o backend do Easypanel e o local a porta 4000.
function resolveApiBase(): string {
  const raw = (process.env.API_URL ?? '').trim().replace(/\/+$/, '');
  if (!raw) {
    return isProd ? 'https://assinatura-designerv2.rzkso2.easypanel.host/api' : 'http://localhost:4000/api';
  }
  return raw.endsWith('/api') ? raw : `${raw}/api`;
}

const nextConfig: NextConfig = {
  // `env` grava o valor no bundle na hora do build: é o que deixa o navegador ler API_URL sem o
  // prefixo NEXT_PUBLIC_.
  env: {
    API_URL: resolveApiBase(),
  },
  images: {
    remotePatterns: [
      {
        protocol: 'https',
        hostname: 'pub-041004270f10418bb8c5f4abc56dde7f.r2.dev',
        pathname: '/**',
      },
      {
        protocol: 'https',
        hostname: '**.r2.dev',
        pathname: '/**',
      },
      {
        protocol: 'https',
        hostname: 'images.unsplash.com',
        pathname: '/**',
      },
    ],
  },
  async headers() {
    return [
      {
        source: '/(.*)',
        headers: securityHeaders,
      },
    ];
  },
  // A antiga tela "Gestão de Tenants" foi removida; o endereço cai nas Configurações gerais.
  async redirects() {
    return [
      {
        source: '/configuracoes/tenants',
        destination: '/configuracoes',
        permanent: false,
      },
    ];
  },
};

export default nextConfig;
