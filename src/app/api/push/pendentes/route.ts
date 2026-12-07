import { NextResponse } from 'next/server';
import { criarClienteServidor } from '@/lib/supabase/server';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

// Endpoint consultado pelo service worker quando chega um push vazio.
// Retorna as notificações mais recentes NÃO LIDAS do usuário, para o SW
// montar as notificações do sistema operacional.
export async function GET() {
  const supabase = await criarClienteServidor();
  const { data: claims } = await supabase.auth.getClaims();
  const uid = claims?.claims?.sub;
  if (!uid) return NextResponse.json({ itens: [] }, { status: 401 });

  const { data } = await supabase.from('notificacoes')
    .select('id, titulo, mensagem, link, criado_em')
    .eq('usuario_id', uid).eq('lida', false)
    .order('criado_em', { ascending: false })
    .limit(5);

  return NextResponse.json({ itens: data ?? [] }, {
    headers: { 'Cache-Control': 'no-store' },
  });
}
