import { NextResponse } from 'next/server';
import { criarClienteServidor } from '@/lib/supabase/server';
import { planilhaC6Pix, chaveC6 } from '@/lib/c6/planilha';
import { calcularRescisoes } from '@/lib/rescisoes';

export const dynamic = 'force-dynamic';
export const revalidate = 0;

/** Planilha C6 (Pix em massa) com o líquido das rescisões a pagar. ?data=YYYY-MM-DD */
export async function GET(req: Request) {
  const u = new URL(req.url);
  const dataPg = u.searchParams.get('data') ?? '';
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dataPg)) return NextResponse.json({ erro: 'data inválida' }, { status: 400 });

  const supabase = await criarClienteServidor();
  const { data: claims } = await supabase.auth.getClaims();
  if (!claims?.claims?.sub) return NextResponse.redirect(new URL('/login', req.url));
  const { data: perfil } = await supabase.from('perfis').select('papel, ativo').eq('id', claims.claims.sub).single();
  if (!perfil?.ativo || !['admin', 'rh', 'financeiro'].includes(perfil.papel)) return NextResponse.json({ erro: 'sem permissão' }, { status: 403 });

  const ids = u.searchParams.getAll('id');
  const [a, m, d] = dataPg.split('-');
  const linhas = (await calcularRescisoes(supabase))
    .filter((r) => r.status === 'a_pagar' && r.pix && r.liquido > 0 && (!ids.length || ids.includes(r.id)))
    .map((r) => ({ r, ch: chaveC6(r.pix!) }))
    .filter(({ ch }) => ch.tipo !== 'invalida')
    .flatMap(({ r, ch }) => {
      const base = { nome: r.nome, chave: ch.chave, data: `${d}/${m}/${a}` };
      // Multa do art. 479 paga por fora: Pix separado do valor do TRCT
      if (r.multaPorFora > 0) return [
        { ...base, valor: Math.round((r.liquido - r.multaPorFora) * 100) / 100, descricao: 'Rescisao contrato de experiencia' },
        { ...base, valor: r.multaPorFora, descricao: 'Indenizacao art 479 CLT' },
      ];
      return [{ ...base, valor: r.liquido, descricao: 'Rescisao contrato de experiencia' }];
    });
  if (!linhas.length) return NextResponse.json({ erro: 'Nenhuma rescisão a pagar com chave Pix válida.' }, { status: 400 });

  const buf = await planilhaC6Pix(linhas);
  return new NextResponse(new Uint8Array(buf), { headers: {
    'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    'Content-Disposition': `attachment; filename="C6-pix-rescisoes-${dataPg}.xlsx"`,
    'Cache-Control': 'no-store, no-cache, must-revalidate, max-age=0',
  } });
}
