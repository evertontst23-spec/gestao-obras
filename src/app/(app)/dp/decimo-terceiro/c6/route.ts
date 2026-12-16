import { NextResponse } from 'next/server';
import { criarClienteServidor } from '@/lib/supabase/server';
import { planilhaC6Pix, chaveC6 } from '@/lib/c6/planilha';
import { calcularSegundaParcela, ANO } from '@/lib/decimo/segunda';

export const dynamic = 'force-dynamic';
export const revalidate = 0;

/** Planilha C6 (Pix em massa) da 2ª parcela do 13º — só quem tem chave Pix e valor a receber. ?data=YYYY-MM-DD */
export async function GET(req: Request) {
  const u = new URL(req.url);
  const dataPg = u.searchParams.get('data') ?? '';
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dataPg)) return NextResponse.json({ erro: 'data inválida' }, { status: 400 });

  const supabase = await criarClienteServidor();
  const { data: claims } = await supabase.auth.getClaims();
  const uid = claims?.claims?.sub;
  if (!uid) return NextResponse.redirect(new URL('/login', req.url));
  const { data: perfil } = await supabase.from('perfis').select('papel, ativo').eq('id', uid).single();
  if (!perfil?.ativo || !['admin', 'rh', 'financeiro'].includes(perfil.papel)) return NextResponse.json({ erro: 'sem permissão' }, { status: 403 });

  const [a, m, d] = dataPg.split('-');
  const linhas = (await calcularSegundaParcela(supabase))
    .filter((l) => l.segunda > 0 && l.pix && !l.aguardaEmpresa)
    .map((l) => ({ l, ch: chaveC6(l.pix!) }))
    .filter(({ ch }) => ch.tipo !== 'invalida')
    .map(({ l, ch }) => ({ nome: l.nome, chave: ch.chave, valor: l.segunda, data: `${d}/${m}/${a}`, descricao: `13 salario 2a parcela ${ANO}` }));
  if (!linhas.length) return NextResponse.json({ erro: 'Ninguém com chave Pix válida e valor a receber.' }, { status: 400 });

  const buf = await planilhaC6Pix(linhas);
  return new NextResponse(new Uint8Array(buf), { headers: {
    'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    'Content-Disposition': `attachment; filename="C6-pix-13-segunda-parcela-${ANO}-${linhas.length}pessoas.xlsx"`,
    'Cache-Control': 'no-store, no-cache, must-revalidate, max-age=0',
  } });
}
