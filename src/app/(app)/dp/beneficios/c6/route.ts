import { NextResponse } from 'next/server';
import { criarClienteServidor } from '@/lib/supabase/server';
import { planilhaC6Pix } from '@/lib/c6/planilha';
import { recebedoresBeneficios } from '@/lib/c6/beneficios';

export const dynamic = 'force-dynamic';
export const revalidate = 0;

/** Exporta os benefícios do mês no modelo do C6 Bank (Pix em massa). Só quem tem chave e ainda não foi pago.
 *  Padrão: SÓ quem está fora da Flash (terceirizados A2/IDERES/Mundial/Fênix e sem CNPJ).
 *  Os da CAD já recebem pela Flash e não precisam de Pix aqui.
 *  Para trazer todos (comportamento antigo), passe `?escopo=todos`. */
export async function GET(req: Request) {
  const u = new URL(req.url);
  const mes = u.searchParams.get('mes') ?? '';
  const dataPg = u.searchParams.get('data') ?? '';
  const escopo = u.searchParams.get('escopo') ?? '';
  const compId = u.searchParams.get('comp') ?? undefined;
  if (!/^\d{4}-\d{2}$/.test(mes) || !/^\d{4}-\d{2}-\d{2}$/.test(dataPg)) return NextResponse.json({ erro: 'mês ou data inválidos' }, { status: 400 });
  const supabase = await criarClienteServidor();
  const { data: claims } = await supabase.auth.getClaims();
  const uid = claims?.claims?.sub;
  if (!uid) return NextResponse.redirect(new URL('/login', req.url));
  const { data: perfil } = await supabase.from('perfis').select('papel, ativo').eq('id', uid).single();
  if (!perfil?.ativo || !['admin', 'rh', 'financeiro'].includes(perfil.papel)) return NextResponse.json({ erro: 'sem permissão' }, { status: 403 });

  const foraFlashApenas = escopo !== 'todos'; // padrão: só os separados
  const { recebedores } = await recebedoresBeneficios(supabase, mes, false, foraFlashApenas, compId);
  const [a, m, d] = dataPg.split('-');
  const linhas = recebedores.filter((r) => r.chave).map((r) => ({
    nome: r.nome, chave: r.chave!, valor: r.valor, data: `${d}/${m}/${a}`,
    descricao: r.tipo === 'empresa' ? 'Beneficios funcionarios' : 'Pagamento de beneficios',
  }));
  if (!linhas.length) return NextResponse.json({ erro: foraFlashApenas
    ? 'Ninguém com chave Pix nos pagamentos separados (fora da Flash). Cadastre o Pix do funcionário ou da empresa.'
    : 'Ninguém com chave Pix para pagar neste mês' }, { status: 400 });
  const buf = await planilhaC6Pix(linhas);
  const sufixo = foraFlashApenas ? `${linhas.length}pessoas-separados` : `${linhas.length}pessoas`;
  return new NextResponse(new Uint8Array(buf), { headers: {
    'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    'Content-Disposition': `attachment; filename="C6-pix-beneficios-${mes}-${sufixo}.xlsx"`,
    'Cache-Control': 'no-store, no-cache, must-revalidate, max-age=0',
  } });
}
