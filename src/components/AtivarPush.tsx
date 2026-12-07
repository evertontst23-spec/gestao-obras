'use client';
import { useEffect, useState } from 'react';
import { criarClienteNavegador } from '@/lib/supabase/client';

const VAPID_PUBLIC = 'BPVP4xUf2GiqNKsCO9yzw4lf2vTXo8eDoKfrBGDNRkoKX7bTZiUwR8IlRqBjIwffUifvizsPM23EG9E9m9TSnAI';

function urlB64ToUint8Array(base64: string) {
  const padding = '='.repeat((4 - (base64.length % 4)) % 4);
  const s = (base64 + padding).replace(/-/g, '+').replace(/_/g, '/');
  const raw = atob(s);
  const out = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i);
  return out;
}

type Estado = 'checando' | 'nao_suportado' | 'bloqueada' | 'desativada' | 'ativa' | 'ativando' | 'desativando';

export function AtivarPush() {
  const [estado, setEstado] = useState<Estado>('checando');
  const [erro, setErro] = useState<string | null>(null);

  useEffect(() => {
    (async () => {
      if (typeof window === 'undefined') return;
      if (!('serviceWorker' in navigator) || !('PushManager' in window) || !('Notification' in window)) {
        setEstado('nao_suportado'); return;
      }
      if (Notification.permission === 'denied') { setEstado('bloqueada'); return; }
      try {
        const reg = await navigator.serviceWorker.ready;
        const sub = await reg.pushManager.getSubscription();
        setEstado(sub ? 'ativa' : 'desativada');
      } catch { setEstado('desativada'); }
    })();
  }, []);

  async function ativar() {
    setErro(null); setEstado('ativando');
    try {
      if (Notification.permission !== 'granted') {
        const p = await Notification.requestPermission();
        if (p !== 'granted') { setEstado('bloqueada'); return; }
      }
      const reg = await navigator.serviceWorker.ready;
      const sub = await reg.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: urlB64ToUint8Array(VAPID_PUBLIC),
      });
      const subJson = sub.toJSON();
      const supabase = criarClienteNavegador();
      const { error } = await supabase.rpc('push_registrar', {
        p_endpoint: subJson.endpoint!,
        p_p256dh: subJson.keys!.p256dh,
        p_auth: subJson.keys!.auth,
        p_user_agent: navigator.userAgent.slice(0, 200),
      });
      if (error) throw error;
      setEstado('ativa');
    } catch (e) {
      setErro((e as Error).message ?? 'erro desconhecido');
      setEstado('desativada');
    }
  }

  async function desativar() {
    setEstado('desativando');
    try {
      const reg = await navigator.serviceWorker.ready;
      const sub = await reg.pushManager.getSubscription();
      if (sub) {
        const endpoint = sub.endpoint;
        await sub.unsubscribe();
        const supabase = criarClienteNavegador();
        await supabase.rpc('push_desregistrar', { p_endpoint: endpoint });
      }
      setEstado('desativada');
    } catch (e) {
      setErro((e as Error).message ?? 'erro desconhecido');
      setEstado('ativa');
    }
  }

  if (estado === 'checando') return <div className="text-xs text-concreto-500">verificando notificações…</div>;

  if (estado === 'nao_suportado') return (
    <div className="rounded-md border border-concreto-200 bg-concreto-50 p-3 text-sm text-concreto-700">
      Este navegador não suporta notificações push. Use Chrome, Edge ou Safari no celular / desktop.
    </div>);

  if (estado === 'bloqueada') return (
    <div className="rounded-md border border-atraso-200 bg-atraso-50 p-3 text-sm text-atraso-800">
      Notificações estão <b>bloqueadas</b> neste dispositivo. Abra as configurações do navegador para o site
      Gestão de Obras e permita notificações, depois recarregue esta página.
    </div>);

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center gap-3">
        <div className="text-sm">
          <b>{estado === 'ativa' ? '🔔 Notificações push ativas' : '🔕 Notificações push desativadas'}</b>
          <div className="text-xs text-concreto-500">Alertas do sistema (contratos de experiência, contas vencidas, medições…) chegam na tela do celular, mesmo com o app fechado.</div>
        </div>
        {estado === 'ativa' ? (
          <button onClick={desativar} disabled={estado !== 'ativa'}
            className="rounded-md border border-concreto-300 bg-superficie px-3 py-2 text-sm font-semibold text-concreto-700 hover:bg-concreto-50 disabled:opacity-50">
            Desativar
          </button>
        ) : (
          <button onClick={ativar} disabled={estado === 'ativando'}
            className="rounded-md bg-sinal-500 px-3 py-2 text-sm font-semibold text-white hover:bg-sinal-600 disabled:opacity-50">
            {estado === 'ativando' ? 'Ativando…' : 'Ativar notificações no celular'}
          </button>)}
      </div>
      {erro && <div className="text-xs text-atraso-700">Erro: {erro}</div>}
      {estado === 'ativa' && (
        <div className="text-xs text-concreto-500">
          Dica: no celular, instale o app pela opção <b>"Adicionar à tela inicial"</b> do navegador para receber as notificações como um app nativo.
        </div>)}
    </div>);
}
