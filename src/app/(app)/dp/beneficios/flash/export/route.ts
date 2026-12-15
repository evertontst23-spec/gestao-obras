import { NextResponse } from 'next/server';
import { criarClienteServidor } from '@/lib/supabase/server';
import { xlsxSimples } from '@/lib/xlsx/simples';

export const dynamic = 'force-dynamic';
export const revalidate = 0;

const fmtCpf = (s: string | null) => {
  const n = (s ?? '').replace(/\D/g, '').padStart(11, '0');
  return n.length === 11 ? `${n.slice(0, 3)}.${n.slice(3, 6)}.${n.slice(6, 9)}-${n.slice(9)}` : (s ?? '');
};
const reaisFlash = (v: number) => `R$${v.toFixed(2)}`;

type L = { funcionario_id: string; tipo: string; valor_total: number;
  funcionarios: { nome: string; cpf: string | null; ativo: boolean; data_demissao: string | null; beneficio_pelo_c6: boolean; empregadores: { cnpj: string | null } | null } | null };

/** Exporta os benefícios da competência no modelo de pedido da Flash (CNPJ, Nome, CPF, Alimentação, Mobilidade). */
export async function GET(req: Request) {
  const u = new URL(req.url);
  const compId = u.searchParams.get('comp') ?? '';
  const mes = u.searchParams.get('mes') ?? '';
  // Aceita ?comp=<uuid> (preferido) OU ?mes=yyyy-mm (compat)
  if (!compId && !/^\d{4}-\d{2}$/.test(mes)) return NextResponse.json({ erro: 'informe ?comp=<id> ou ?mes=yyyy-mm' }, { status: 400 });

  const supabase = await criarClienteServidor();
  const { data: claims } = await supabase.auth.getClaims();
  const uid = claims?.claims?.sub;
  if (!uid) return NextResponse.redirect(new URL('/login', req.url));
  const { data: perfil } = await supabase.from('perfis').select('papel, ativo').eq('id', uid).single();
  if (!perfil?.ativo || !['admin', 'rh', 'financeiro'].includes(perfil.papel)) return NextResponse.json({ erro: 'sem permissão' }, { status: 403 });

  // Busca a competência: por id direto, ou pelo mês. Se o mês tiver mais de uma tanda, pega a MAIS RECENTE (que é a que normalmente se está fechando).
  let comp: { id: string; competencia: string | null } | null = null;
  if (compId) {
    const { data } = await supabase.from('beneficio_competencias').select('id, competencia').eq('id', compId).maybeSingle();
    comp = data;
  } else {
    const { data } = await supabase.from('beneficio_competencias').select('id, competencia')
      .gte('competencia', `${mes}-01`).lt('competencia', `${mes}-31`)
      .order('competencia', { ascending: false }).limit(1);
    comp = (data ?? [])[0] ?? null;
  }
  if (!comp) return NextResponse.json({ erro: 'competência não encontrada' }, { status: 404 });
  const primeiroDiaComp = comp.competencia?.slice(0, 10) ?? '';

  const { data: linhasRaw } = await supabase.from('beneficio_linhas')
    .select('funcionario_id, tipo, valor_total, funcionarios(nome, cpf, ativo, data_demissao, beneficio_pelo_c6, empregadores(cnpj))').eq('competencia_id', comp.id);
  const linhas = (linhasRaw ?? []) as unknown as L[];

  const porFunc = new Map<string, { nome: string; cpf: string | null; cnpj: string | null; alim: number; mob: number }>();
  for (const l of linhas) {
    const f = l.funcionarios; if (!f) continue;
    if (!f.ativo && f.data_demissao && primeiroDiaComp && f.data_demissao < primeiroDiaComp) continue;
    if (f.beneficio_pelo_c6) continue; // marcado para pagar pelo C6 fora da Flash
    const p = porFunc.get(l.funcionario_id) ?? { nome: f.nome, cpf: f.cpf, cnpj: f.empregadores?.cnpj ?? null, alim: 0, mob: 0 };
    if (l.tipo === 'alimentacao') p.alim += Number(l.valor_total);
    if (l.tipo === 'passagem') p.mob += Number(l.valor_total);
    porFunc.set(l.funcionario_id, p);
  }
  // Só entra na planilha Flash quem tem CNPJ do empregador (pessoal próprio) e CPF.
  // Terceirizados (IDERES/Fênix) e parceiras (A2/Mundial) recebem benefícios pela
  // empresa deles, não pela Flash da CAD: sem CNPJ válido aqui, a Flash rejeita a linha.
  const rows = [...porFunc.values()]
    .filter((p) => p.alim + p.mob > 0 && !!p.cnpj && !!p.cpf)
    .sort((a, b) => a.nome.localeCompare(b.nome))
    .map((p) => [p.cnpj!, p.nome, fmtCpf(p.cpf), reaisFlash(p.alim), reaisFlash(p.mob)]);

  const buf = await xlsxSimples('Flash', ['CNPJ', 'NOME COMPLETO', 'CPF', 'ALIMENTACAO E REFEICAO (R$)', 'MOBILIDADE EXCLUSIVO (R$)'], rows);
  return new NextResponse(new Uint8Array(buf), { headers: {
    'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    'Content-Disposition': `attachment; filename="pedido-beneficios-flash-${mes}-${rows.length}pessoas.xlsx"`,
    'Cache-Control': 'no-store, no-cache, must-revalidate, max-age=0',
  } });
}
