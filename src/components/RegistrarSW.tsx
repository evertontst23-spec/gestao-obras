'use client';
import { useEffect } from 'react';

// Registra o service worker e, a cada carga de pagina, pede a ele que verifique
// se existe uma versao nova. Se houver, ativa o novo SW e recarrega a pagina
// para que as alteracoes cheguem imediatamente ao usuario — sem precisar
// desinstalar nada ou dar Ctrl+Shift+R.
// Controle de "circuit breaker": se tivermos mais de N reloads em poucos
// segundos (por bug de SW retornando conteudo diferente a cada request),
// paramos de recarregar — para o usuario conseguir usar o sistema.
const CHAVE_CB = 'sw-reload-circuit-breaker';
function proibiuReload(): boolean {
  try {
    const raw = sessionStorage.getItem(CHAVE_CB);
    const agora = Date.now();
    const janela = raw ? JSON.parse(raw) as { t: number[] } : { t: [] };
    janela.t = janela.t.filter((t) => agora - t < 30_000); // ultimos 30s
    janela.t.push(agora);
    sessionStorage.setItem(CHAVE_CB, JSON.stringify(janela));
    // 3 recarregamentos em 30s = loop. Bloqueia.
    return janela.t.length >= 3;
  } catch {
    return false;
  }
}

export function RegistrarSW() {
  useEffect(() => {
    if (!('serviceWorker' in navigator) || process.env.NODE_ENV !== 'production') return;

    let recarregou = false;
    // Quando o navegador troca o SW ativo (depois de SKIP_WAITING), recarrega
    // UMA vez para as paginas passarem a usar o codigo novo. Mas so se ja
    // havia um controller antes (evita reload na primeira visita quando o
    // SW assume o controle da pagina pela primeira vez) e so se nao
    // estivermos num loop (circuit breaker).
    const controllerInicial = navigator.serviceWorker.controller;
    navigator.serviceWorker.addEventListener('controllerchange', () => {
      if (recarregou) return;
      if (!controllerInicial) return; // primeira adocao, nao e update
      if (proibiuReload()) {
        console.warn('[sw] reload cancelado — possivel loop de atualizacao');
        return;
      }
      recarregou = true;
      window.location.reload();
    });

    navigator.serviceWorker.register('/sw.js').then((reg) => {
      // Se ja ha um SW esperando, ativa ele agora
      if (reg.waiting) reg.waiting.postMessage({ type: 'SKIP_WAITING' });

      // Quando um novo SW comeca a instalar, pede ativacao assim que estiver pronto
      reg.addEventListener('updatefound', () => {
        const novo = reg.installing;
        if (!novo) return;
        novo.addEventListener('statechange', () => {
          if (novo.state === 'installed' && navigator.serviceWorker.controller) {
            novo.postMessage({ type: 'SKIP_WAITING' });
          }
        });
      });

      // Pede verificacao de atualizacao ao abrir o app
      reg.update().catch(() => {});
      // E a cada 5 minutos enquanto o app estiver aberto
      setInterval(() => reg.update().catch(() => {}), 5 * 60 * 1000);
    }).catch(() => {});
  }, []);
  return null;
}
