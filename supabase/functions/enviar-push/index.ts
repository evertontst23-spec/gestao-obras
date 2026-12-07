// Edge Function: dispara Web Push para as assinaturas do usuário da notificação.
// Chamada pelo trigger pg_net sempre que uma linha nova entra em `notificacoes`.
//
// Envia PUSH SEM payload — o service worker recebe só o "poke" e busca as
// notificações pendentes do banco (via /api/push/pendentes). Isso evita a
// complexidade da criptografia de payload (RFC 8291) e deixa a função enxuta.

import webpush from 'npm:web-push@3.6.7';
import { createClient } from 'jsr:@supabase/supabase-js@2';

const VAPID_PUBLIC = Deno.env.get('VAPID_PUBLIC_KEY') ?? '';
const VAPID_PRIVATE = Deno.env.get('VAPID_PRIVATE_KEY') ?? '';
const VAPID_SUBJECT = Deno.env.get('VAPID_SUBJECT') ?? 'mailto:contato@cad.eng.br';

if (VAPID_PUBLIC && VAPID_PRIVATE) {
  webpush.setVapidDetails(VAPID_SUBJECT, VAPID_PUBLIC, VAPID_PRIVATE);
}

const SB_URL = Deno.env.get('SUPABASE_URL') ?? '';
const SB_SERVICE = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '';

Deno.serve(async (req) => {
  if (req.method !== 'POST') {
    return new Response(JSON.stringify({ erro: 'use POST' }), { status: 405 });
  }
  if (!VAPID_PUBLIC || !VAPID_PRIVATE) {
    return new Response(JSON.stringify({ erro: 'VAPID keys não configuradas' }), { status: 500 });
  }

  let body: { notificacao_id?: string };
  try { body = await req.json(); } catch { return new Response('bad json', { status: 400 }); }
  const notifId = body.notificacao_id;
  if (!notifId) return new Response('sem notificacao_id', { status: 400 });

  const supa = createClient(SB_URL, SB_SERVICE);

  // Busca a notificação (só para saber o usuário dono)
  const { data: notif } = await supa.from('notificacoes')
    .select('id, usuario_id').eq('id', notifId).maybeSingle();
  if (!notif) return new Response(JSON.stringify({ enviados: 0, motivo: 'notificacao nao encontrada' }));

  // Busca todas as assinaturas desse usuário
  const { data: subs } = await supa.from('push_subscriptions')
    .select('id, endpoint, p256dh, auth')
    .eq('usuario_id', notif.usuario_id);
  if (!subs || subs.length === 0) return new Response(JSON.stringify({ enviados: 0, motivo: 'sem assinaturas' }));

  const resultados: { id: string; ok: boolean; status?: number; erro?: string }[] = [];
  const paraDeletar: string[] = [];

  for (const s of subs) {
    const subscription = {
      endpoint: s.endpoint,
      keys: { p256dh: s.p256dh, auth: s.auth },
    };
    try {
      // Payload vazio: o SW vai buscar as pendentes no backend.
      await webpush.sendNotification(subscription, '', { TTL: 60, urgency: 'high' });
      resultados.push({ id: s.id, ok: true });
    } catch (e: unknown) {
      const err = e as { statusCode?: number; message?: string };
      resultados.push({ id: s.id, ok: false, status: err.statusCode, erro: err.message });
      // 404/410 = endpoint morto → remove
      if (err.statusCode === 404 || err.statusCode === 410) {
        paraDeletar.push(s.id);
      }
    }
  }

  if (paraDeletar.length > 0) {
    await supa.from('push_subscriptions').delete().in('id', paraDeletar);
  }
  // Marca ultimo_uso
  const idsOk = resultados.filter((r) => r.ok).map((r) => r.id);
  if (idsOk.length > 0) {
    await supa.from('push_subscriptions').update({ ultimo_uso: new Date().toISOString() }).in('id', idsOk);
  }

  return new Response(JSON.stringify({
    notificacao_id: notifId,
    assinaturas: subs.length,
    enviados: resultados.filter((r) => r.ok).length,
    removidos: paraDeletar.length,
  }), { headers: { 'Content-Type': 'application/json' } });
});
