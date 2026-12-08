/** @type {import('next').NextConfig} */

// URL do Supabase para liberar conexao e upload de Storage no CSP.
// Lida em build time via `process.env.NEXT_PUBLIC_SUPABASE_URL`.
const SUPABASE_URL = process.env.NEXT_PUBLIC_SUPABASE_URL || 'https://*.supabase.co';
// Extrai so a origem (sem path) para colocar no CSP.
const supabaseOrigem = (() => {
  try { return new URL(SUPABASE_URL).origin; } catch { return 'https://*.supabase.co'; }
})();

// CSP baseline.
// - `'unsafe-inline'` em script: necessario enquanto Next 15 injeta scripts
//   inline sem nonce em Server Components; vale apertar depois migrando para
//   nonce-based CSP.
// - `'unsafe-eval'` so aparece em dev; em prod Next nao usa.
// - `connect-src` precisa listar Supabase (REST, Realtime wss) para o SDK funcionar.
const cspProducao = [
  "default-src 'self'",
  "script-src 'self' 'unsafe-inline'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob: " + supabaseOrigem,
  "font-src 'self' data:",
  "connect-src 'self' " + supabaseOrigem + ' ' + supabaseOrigem.replace(/^https:/, 'wss:'),
  "media-src 'self' blob:",
  "worker-src 'self' blob:",
  "frame-ancestors 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "object-src 'none'",
  "upgrade-insecure-requests",
].join('; ');

const cspDev = cspProducao
  .replace("script-src 'self' 'unsafe-inline'", "script-src 'self' 'unsafe-inline' 'unsafe-eval'");

const nextConfig = {
  experimental: { serverActions: { bodySizeLimit: '10mb' } },
  async headers() {
    const csp = process.env.NODE_ENV === 'production' ? cspProducao : cspDev;
    return [{
      source: '/(.*)',
      headers: [
        { key: 'Content-Security-Policy', value: csp },
        { key: 'Strict-Transport-Security', value: 'max-age=63072000; includeSubDomains; preload' },
        { key: 'X-Frame-Options', value: 'DENY' },
        { key: 'X-Content-Type-Options', value: 'nosniff' },
        { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
        { key: 'Permissions-Policy', value: 'camera=(self), geolocation=(self), microphone=()' },
        // Previne scripts de leitura cross-origin do executavel JS da pagina
        { key: 'Cross-Origin-Opener-Policy', value: 'same-origin' },
      ],
    }];
  },
};
export default nextConfig;
