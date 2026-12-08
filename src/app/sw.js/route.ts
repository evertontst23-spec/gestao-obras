// Service worker gerado em BUILD TIME, com uma VERSAO fixa por deploy.
// Assim, quando sai um deploy novo, o conteudo deste /sw.js muda, o navegador
// reinstala o service worker (installing → waiting → active) e as alteracoes
// chegam na proxima navegacao — sem precisar desinstalar nada manualmente.
//
// IMPORTANTE: precisa ser force-static. Se for dynamic, o route handler roda
// a cada request, e as env vars de deploy (NETLIFY_BUILD_ID, COMMIT_REF) nao
// estao disponiveis em runtime — caiamos no Date.now() e cada request tinha
// uma VERSAO diferente, o que fazia o browser reinstalar o SW em loop e
// recarregar a pagina indefinidamente (controllerchange → reload).

export const dynamic = 'force-static';

// Avaliado uma unica vez, em build time. No Netlify, COMMIT_REF e
// NETLIFY_BUILD_ID estao disponiveis no ambiente de build.
const VERSAO_BUILD =
  process.env.NETLIFY_BUILD_ID ||
  process.env.COMMIT_REF ||
  process.env.BUILD_ID ||
  ('dev-' + String(Date.now()));

export function GET() {
  const body = `// Gerado em build time — nao editar.
const VERSAO = ${JSON.stringify('obras-' + VERSAO_BUILD)};
const ESTATICOS = ['/offline', '/icon.svg', '/manifest.webmanifest'];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(VERSAO).then((c) => c.addAll(ESTATICOS)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys()
    .then((ks) => Promise.all(ks.filter((k) => k !== VERSAO).map((k) => caches.delete(k))))
    .then(() => self.clients.claim()));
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
    e.respondWith(caches.match(req).then((r) => r || fetch(req).then((res) => {
      const c = res.clone(); caches.open(VERSAO).then((k) => k.put(req, c)); return res;
    })));
    return;
  }
  if (req.mode === 'navigate') {
    e.respondWith(fetch(req).then((res) => {
      const c = res.clone(); caches.open(VERSAO).then((k) => k.put(req, c)); return res;
    }).catch(() => caches.match(req).then((r) => r || caches.match('/offline'))));
  }
});

// Web Push: ao receber um "poke" vazio do servidor, busca as notificacoes
// pendentes (ultimas nao lidas) e mostra uma para cada.
self.addEventListener('push', (e) => {
  e.waitUntil((async () => {
    try {
      const res = await fetch('/api/push/pendentes', { credentials: 'include' });
      if (!res.ok) throw new Error('pendentes ' + res.status);
      const data = await res.json();
      const items = Array.isArray(data.itens) ? data.itens : [];
      if (items.length === 0) {
        await self.registration.showNotification('Gestão de Obras', {
          body: 'Você tem uma notificação nova.',
          icon: '/icon.svg', badge: '/icon.svg', tag: 'generic',
        });
        return;
      }
      for (const n of items.slice(0, 5)) {
        await self.registration.showNotification(n.titulo || 'Gestão de Obras', {
          body: n.mensagem || '',
          icon: '/icon.svg', badge: '/icon.svg',
          tag: n.id || 'notif-' + Date.now(),
          data: { url: n.link || '/notificacoes', id: n.id },
          renotify: true,
        });
      }
    } catch (e) {
      await self.registration.showNotification('Gestão de Obras', {
        body: 'Você tem uma notificação nova.', icon: '/icon.svg', badge: '/icon.svg', tag: 'fallback',
      });
    }
  })());
});

self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  const url = (e.notification.data && e.notification.data.url) || '/notificacoes';
  e.waitUntil((async () => {
    const abertos = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    for (const c of abertos) {
      if (c.url.includes(url)) { c.focus(); return; }
    }
    await self.clients.openWindow(url);
  })());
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
