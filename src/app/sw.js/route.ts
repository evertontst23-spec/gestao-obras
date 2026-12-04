// Service worker gerado dinamicamente, com uma VERSAO que muda a cada build/deploy.
// Assim, quando sai um deploy novo, o conteudo deste /sw.js muda, o navegador
// reinstala o service worker (installing → waiting → active) e as alteracoes
// chegam na proxima navegacao — sem precisar desinstalar nada manualmente.

export const dynamic = 'force-static';

export function GET() {
  const versao =
    process.env.NETLIFY_BUILD_ID ||
    process.env.COMMIT_REF ||
    process.env.BUILD_ID ||
    String(Date.now());

  const body = `// Gerado automaticamente a cada build — nao editar.
const VERSAO = ${JSON.stringify('obras-' + versao)};
const ESTATICOS = ['/offline', '/icon.svg', '/manifest.webmanifest'];

self.addEventListener('install', (e) => {
  e.waitUntil(
    caches.open(VERSAO)
      .then((c) => c.addAll(ESTATICOS))
      .then(() => self.skipWaiting())
  );
});
self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys()
      .then((ks) => Promise.all(ks.filter((k) => k !== VERSAO).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});
self.addEventListener('message', (e) => {
  if (e.data && e.data.type === 'SKIP_WAITING') self.skipWaiting();
});
self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;
  if (url.pathname.startsWith('/_next/static/')) {
    e.respondWith(
      caches.match(req).then((r) => r || fetch(req).then((res) => {
        const c = res.clone();
        caches.open(VERSAO).then((k) => k.put(req, c));
        return res;
      }))
    );
    return;
  }
  if (req.mode === 'navigate') {
    e.respondWith(
      fetch(req).then((res) => {
        const c = res.clone();
        caches.open(VERSAO).then((k) => k.put(req, c));
        return res;
      }).catch(() => caches.match(req).then((r) => r || caches.match('/offline')))
    );
  }
});
`;
  return new Response(body, {
    headers: {
      'Content-Type': 'application/javascript; charset=utf-8',
      'Cache-Control': 'no-cache, no-store, must-revalidate',
      'Service-Worker-Allowed': '/',
    },
  });
}
