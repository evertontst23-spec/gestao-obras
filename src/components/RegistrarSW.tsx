'use client';
import { useEffect } from 'react';

// Registra o service worker e, a cada carga de pagina, pede a ele que verifique
// se existe uma versao nova. Se houver, ativa o novo SW e recarrega a pagina
// para que as alteracoes cheguem imediatamente ao usuario — sem precisar
// desinstalar nada ou dar Ctrl+Shift+R.
export function RegistrarSW() {
  useEffect(() => {
    if (!('serviceWorker' in navigator) || process.env.NODE_ENV !== 'production') return;

    let recarregou = false;
    // Quando o navegador troca o SW ativo (depois de SKIP_WAITING), recarrega
    // uma vez para que as paginas passem a usar o codigo novo.
    navigator.serviceWorker.addEventListener('controllerchange', () => {
      if (recarregou) return;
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
