// Pagina de emergencia: desinstala todos os service workers e limpa todos
// os caches do dominio. Serve para destravar quando um SW bugado deixa o
// sistema em loop de recarga. Nao usa o layout (eh um route handler), entao
// nao carrega o RegistrarSW.

export const dynamic = 'force-static';

export function GET() {
  const html = `<!doctype html>
<html lang="pt-br">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width,initial-scale=1">
  <title>Zerando service worker…</title>
  <style>
    body{font-family:system-ui,sans-serif;max-width:480px;margin:40px auto;padding:0 20px;color:#111;}
    h1{font-size:18px;margin:0 0 12px}
    code{background:#f3f4f6;padding:2px 6px;border-radius:4px;font-size:13px}
    .ok{color:#15803d} .err{color:#b91c1c}
    #log li{margin:4px 0;font-size:14px}
    button{margin-top:16px;padding:10px 16px;background:#0f172a;color:#fff;border:0;border-radius:6px;font-size:14px;cursor:pointer}
  </style>
</head>
<body>
  <h1>Zerando service worker e cache…</h1>
  <ul id="log"></ul>
  <button id="voltar" style="display:none" onclick="location.href='/'">Voltar ao sistema</button>
  <script>
  (async () => {
    const log = document.getElementById('log');
    const add = (txt, cls) => { const li = document.createElement('li'); li.className = cls || ''; li.textContent = txt; log.appendChild(li); };
    try {
      if ('serviceWorker' in navigator) {
        const regs = await navigator.serviceWorker.getRegistrations();
        add('Encontrados ' + regs.length + ' service worker(s).');
        for (const r of regs) { await r.unregister(); add('Desinstalado: ' + (r.scope || '?'), 'ok'); }
      } else add('Service worker nao suportado neste navegador.');
      if ('caches' in self) {
        const ks = await caches.keys();
        add('Encontrados ' + ks.length + ' cache(s).');
        for (const k of ks) { await caches.delete(k); add('Removido cache: ' + k, 'ok'); }
      }
      try { sessionStorage.removeItem('sw-reload-circuit-breaker'); } catch(_) {}
      add('Pronto. Agora voce pode voltar ao sistema.', 'ok');
      document.getElementById('voltar').style.display = 'inline-block';
    } catch (e) { add('Erro: ' + (e && e.message || e), 'err'); }
  })();
  </script>
</body>
</html>`;
  return new Response(html, {
    headers: {
      'Content-Type': 'text/html; charset=utf-8',
      'Cache-Control': 'no-store',
    },
  });
}
