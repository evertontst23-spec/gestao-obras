import { NextResponse } from 'next/server';
import { criarClienteServidor } from '@/lib/supabase/server';
import { planilhaC6Pix, type LinhaPix } from '@/lib/c6/planilha';

/** Exporta a planilha C6 Pix do fechamento mensal — apenas das categorias selecionadas no Resumo para Wellington.
 * Query string: ?mes=YYYY-MM&data=DD/MM/YYYY&cats=clt,pj,acordo,terceiros
 * Só inclui quem tem chave Pix cadastrada. INSS/FGTS não entram na planilha (são GPS/GRF separadas). */
export async function GET(req: Request) {
  const u = new URL(req.url);
  const mes = u.searchParams.get('mes') ?? '';
  const dataPg = u.searchParams.get('data') ?? '';
  const catsRaw = (u.searchParams.get('cats') ?? '').split(',').map((s) => s.trim()).filter(Boolean);
  const cats = new Set(catsRaw);

  if (!/^\d{4}-\d{2}$/.test(mes)) return NextResponse.json({ erro: 'mês inválido' }, { status: 400 });
  if (!/^\d{2}\/\d{2}\/\d{4}$/.test(dataPg)) return NextResponse.json({ erro: 'data inválida (DD/MM/YYYY)' }, { status: 400 });

  const supabase = await criarClienteServidor();
  const { data: claims } = await supabase.auth.getClaims();
  const uid = claims?.claims?.sub;
  if (!uid) return NextResponse.redirect(new URL('/login', req.url));
  const { data: perfil } = await supabase.from('perfis').select('papel, ativo').eq('id', uid).single();
  if (!perfil?.ativo || !['admin', 'rh', 'financeiro'].includes(perfil.papel)) {
    return NextResponse.json({ erro: 'sem permissão' }, { status: 403 });
  }

  const compIni = `${mes}-01`;
  const [a, m] = mes.split('-').map(Number);
  const compFim = new Date(Date.UTC(a, m, 0)).toISOString().slice(0, 10);

  const linhas: LinhaPix[] = [];

  // === CLT CAD — saldos dos contracheques ===
  if (cats.has('clt') || cats.has('diferenca_ret')) {
    const { data: ccs } = await supabase.from('v_contracheques')
      .select('funcionario_id, funcionario_nome, saldo_a_pagar_v, diferenca_retroativa_v')
      .eq('competencia', compIni);
    const ids = (ccs ?? []).map((c) => c.funcionario_id);
    if (ids.length) {
      const { data: fns } = await supabase.from('funcionarios').select('id, pix').in('id', ids);
      const mapPix = new Map((fns ?? []).map((f) => [f.id, f.pix]));
      for (const c of ccs ?? []) {
        const chave = mapPix.get(c.funcionario_id);
        if (!chave) continue;
        // Saldo do contracheque oficial (zera quando pago/segurado)
        if (cats.has('clt')) {
          const valor = Number(c.saldo_a_pagar_v);
          if (valor > 0) {
            linhas.push({ nome: c.funcionario_nome, chave, valor, data: dataPg, descricao: 'Saldo folha mensal' });
          }
        }
        // Diferença retroativa (complemento por dias trabalhados antes de 05/11 — fora do contracheque)
        if (cats.has('diferenca_ret')) {
          const valor = Number(c.diferenca_retroativa_v ?? 0);
          if (valor > 0) {
            linhas.push({ nome: c.funcionario_nome, chave, valor, data: dataPg, descricao: 'Complemento retroativo (dias antes de 05/11)' });
          }
        }
      }
    }
  }

  // === PJ, Contrato e Terceirizados/Parceiras ===
  const vinculosAcordo: string[] = [];
  if (cats.has('pj')) vinculosAcordo.push('pj');
  if (cats.has('acordo')) vinculosAcordo.push('acordo');
  if (cats.has('terceiros')) vinculosAcordo.push('clt_parceira', 'terceirizado');

  if (vinculosAcordo.length) {
    const { data: pagamentosMes } = await supabase.from('pagamentos').select('id')
      .eq('tipo', 'adiantamento').eq('status', 'pago').gte('data_pagamento', compIni).lte('data_pagamento', compFim);
    const pgIds = (pagamentosMes ?? []).map((p) => p.id);
    const adtoPorFunc = new Map<string, number>();
    if (pgIds.length) {
      const { data: itens } = await supabase.from('pagamento_itens')
        .select('funcionario_id, valor, removido').in('pagamento_id', pgIds);
      (itens ?? []).forEach((it) => {
        if (it.removido) return;
        adtoPorFunc.set(it.funcionario_id, (adtoPorFunc.get(it.funcionario_id) ?? 0) + Number(it.valor));
      });
    }

    const { data: fnsAcordo } = await supabase.from('v_funcionarios')
      .select('id, nome, vinculo, salario_efetivo, data_admissao, data_demissao, empregador_nome')
      .in('vinculo', vinculosAcordo)
      .filter('empregador_nome', 'ilike', '%');
    const { data: pixMap } = await supabase.from('funcionarios').select('id, pix')
      .in('id', (fnsAcordo ?? []).map((f) => f.id));
    const mapPix = new Map((pixMap ?? []).map((f) => [f.id, f.pix]));

    const diasDoMes = new Date(Date.UTC(a, m, 0)).getUTCDate();
    const empresa40_60 = (emp: string | null | undefined) => emp === 'A2 Engenharia' || emp === 'Mundial';
    const diasTrab = (adm: string | null, dem: string | null) => {
      const inicio = adm && adm > compIni ? adm : compIni;
      const fim = dem && dem < compFim ? dem : compFim;
      if (inicio > compFim || fim < compIni) return 0;
      const d1 = new Date(inicio + 'T00:00:00Z').getTime();
      const d2 = new Date(fim + 'T00:00:00Z').getTime();
      return Math.floor((d2 - d1) / 86400000) + 1;
    };

    for (const f of fnsAcordo ?? []) {
      const chave = mapPix.get(f.id);
      if (!chave) continue;
      const salarioCheio = Number(f.salario_efetivo ?? 0);
      const adto = adtoPorFunc.get(f.id) ?? 0;
      const ehParceira = f.vinculo === 'clt_parceira' || f.vinculo === 'terceirizado';
      let valorMes: number;
      if (ehParceira) {
        const fator = empresa40_60(f.empregador_nome) ? 0.40 : 0.50;
        valorMes = salarioCheio > 0 ? salarioCheio : Math.round((adto / fator) * 100) / 100;
        if (adto <= 0) continue; // só quem recebeu adto entra
      } else {
        const dias = diasTrab(f.data_admissao, f.data_demissao);
        if (dias <= 0) continue;
        valorMes = dias >= diasDoMes ? salarioCheio : Math.round((salarioCheio * dias / diasDoMes) * 100) / 100;
      }
      const saldo = Math.max(0, valorMes - adto);
      if (saldo > 0) {
        const desc = f.vinculo === 'pj' ? 'Pagamento PJ'
          : f.vinculo === 'acordo' ? 'Pagamento contrato'
          : 'Saldo folha mensal';
        linhas.push({ nome: f.nome, chave, valor: saldo, data: dataPg, descricao: desc });
      }
    }
  }

  if (!linhas.length) {
    return NextResponse.json({ erro: 'Nenhum funcionário com chave Pix nas categorias selecionadas' }, { status: 400 });
  }
  if (linhas.length > 100) {
    return NextResponse.json({ erro: `O modelo do C6 aceita até 100 pagamentos por arquivo. Você selecionou ${linhas.length}. Divida em duas remessas.` }, { status: 400 });
  }

  const buf = await planilhaC6Pix(linhas);
  const nomeArquivo = `C6-pix-fechamento-${mes}-${[...cats].sort().join('-')}.xlsx`;
  return new NextResponse(new Uint8Array(buf), { headers: {
    'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    'Content-Disposition': `attachment; filename="${nomeArquivo}"`,
    'Cache-Control': 'no-store',
  } });
}
