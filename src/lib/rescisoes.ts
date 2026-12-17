import 'server-only';
import { avosNoAno, LOTE_1A_PARCELA } from '@/lib/decimo/segunda';

type SB = { from: (t: string) => any }; // eslint-disable-line @typescript-eslint/no-explicit-any

export type ItemResc = { rotulo: string; ref: string; valor: number; tipo: 'provento' | 'desconto'; explica?: string };
export type Rescisao = {
  id: string; funcionarioId: string; nome: string; funcao: string | null; cpf: string | null; pix: string | null;
  admissao: string; desligamento: string; fimContrato: string | null; tipo: string; status: string; observacao: string | null;
  salario: number; itens: ItemResc[]; proventos: number; descontos: number; liquido: number; liquidoCalculado: number; trct: number | null;
  adiantamentoPago: number; decimo2aPago: number; decimo1aPago: number; multaPorFora: number;
  fgts: { baseMesesAnteriores: number; baseRescisao: number; depositos: number; multa40: number; mes: number };
};

const r2 = (v: number) => Math.round(v * 100) / 100;
const br = (v: number) => v.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const dia = (s: string) => Number(s.slice(8, 10));
const diasEntre = (a: string, b: string) => Math.round((Date.parse(b) - Date.parse(a)) / 86400000);

/** INSS progressivo pelas faixas dos parâmetros do DP. */
function inss(base: number, faixas: { ate: number; aliquota: number }[]) {
  let resto = base, anterior = 0, total = 0;
  for (const f of faixas) {
    if (resto <= 0) break;
    const parte = Math.min(base, f.ate) - anterior;
    if (parte > 0) { total += parte * f.aliquota / 100; resto -= parte; }
    anterior = f.ate;
  }
  return r2(total);
}

/** Avos de férias proporcionais: meses do período aquisitivo; fração de 15+ dias conta 1 avo. */
function avosFerias(admissao: string, desligamento: string) {
  const a = new Date(admissao + 'T12:00:00Z'); const d = new Date(desligamento + 'T12:00:00Z');
  let meses = 0; const cursor = new Date(a);
  while (true) {
    const prox = new Date(cursor); prox.setUTCMonth(prox.getUTCMonth() + 1);
    if (prox.getTime() - 86400000 > d.getTime()) break;
    meses++; cursor.setTime(prox.getTime());
  }
  const sobra = Math.round((d.getTime() - cursor.getTime()) / 86400000) + 1;
  return (meses % 12) + (sobra >= 15 ? 1 : 0);
}

/** completa: mostra a rescisão como se o adiantamento de dezembro e a 2ª parcela do 13º não tivessem sido pagos antes (tudo dentro da rescisão). */
export async function calcularRescisoes(supabase: SB, opts: { completa?: boolean } = {}): Promise<Rescisao[]> {
  const { data: rs } = await supabase.from('rescisoes').select('*').order('data_desligamento', { ascending: false });
  const lista = (rs ?? []) as Record<string, any>[]; // eslint-disable-line @typescript-eslint/no-explicit-any
  if (!lista.length) return [];
  const ids = lista.map((r) => r.funcionario_id);
  const [{ data: funcs }, { data: par }, { data: dec1 }, { data: ccs }, { data: adtos }] = await Promise.all([
    supabase.from('v_funcionarios').select('id, nome, funcao_nome, cpf, pix, salario_efetivo, data_admissao').in('id', ids),
    supabase.from('dp_parametros').select('inss_faixas').eq('id', 1).single(),
    supabase.from('pagamento_itens').select('funcionario_id, valor, removido').eq('pagamento_id', LOTE_1A_PARCELA).in('funcionario_id', ids),
    supabase.from('contracheques').select('funcionario_id, competencia, total_vencimentos_v').in('funcionario_id', ids),
    supabase.from('pagamento_itens').select('funcionario_id, valor, categoria, removido, pagamentos!inner(data_pagamento, status)').in('funcionario_id', ids).eq('categoria', 'adiantamento'),
  ]);
  const faixas = (par?.inss_faixas ?? []) as { ate: number; aliquota: number }[];
  const fMap = new Map(((funcs ?? []) as Record<string, any>[]).map((f) => [f.id, f])); // eslint-disable-line @typescript-eslint/no-explicit-any

  return lista.map((r) => {
    const f = fMap.get(r.funcionario_id) ?? {};
    const sal = Number(f.salario_efetivo ?? 0); const diaria = sal / 30;
    const desl: string = r.data_desligamento; const mesDesl = desl.slice(0, 7);
    const adm: string = f.data_admissao;
    const itens: ItemResc[] = [];

    // Saldo de salário do mês do desligamento
    const iniMes = adm && adm.slice(0, 7) === mesDesl ? adm : `${mesDesl}-01`;
    const diasSaldo = diasEntre(iniMes, desl) + 1;
    const saldo = r2(diaria * Math.min(30, diasSaldo));
    itens.push({ rotulo: 'Saldo de salário', ref: `${diasSaldo} dias × R$ ${br(diaria)}`, valor: saldo, tipo: 'provento', explica: `Os ${diasSaldo} dias trabalhados em dezembro (salário de R$ ${br(sal)} ÷ 30 = R$ ${br(diaria)} por dia).` });

    // 13º proporcional do ano (se a 2ª parcela já foi paga, o 13º está quitado e não entra)
    const avos13 = avosNoAno(adm, desl, Number(desl.slice(0, 4)));
    const dec13 = r2(sal / 12 * avos13);
    const dec2aReal = Number(r.decimo_2a_pago ?? 0);
    const dec2aPago = opts.completa ? 0 : dec2aReal;
    const pago1 = ((dec1 ?? []) as any[]).filter((d) => d.funcionario_id === r.funcionario_id && !d.removido).reduce((s, d) => s + Number(d.valor), 0); // eslint-disable-line @typescript-eslint/no-explicit-any
    if (dec2aPago > 0) itens.push({ rotulo: '13º salário', ref: `${avos13}/12`, valor: 0, tipo: 'provento', explica: `Já está todo pago: 1ª parcela R$ ${br(pago1)} em 20/11 e 2ª parcela R$ ${br(dec2aPago)} em 18/12. Não entra de novo.` });
    else itens.push({ rotulo: '13º salário proporcional', ref: `${avos13}/12`, valor: dec13, tipo: 'provento', explica: `${avos13} mês(es) trabalhado(s) no ano com 15 dias ou mais: R$ ${br(sal)} ÷ 12 × ${avos13}. A 1ª parcela já paga é descontada abaixo.` });

    // Férias proporcionais + 1/3
    const avosF = avosFerias(adm, desl);
    const ferias = r2(sal / 12 * avosF);
    if (ferias > 0) {
      itens.push({ rotulo: 'Férias proporcionais', ref: `${avosF}/12`, valor: ferias, tipo: 'provento', explica: `${avosF} mês(es) de trabalho desde a admissão: R$ ${br(sal)} ÷ 12 × ${avosF}. Férias que ele não chegou a tirar.` });
      itens.push({ rotulo: '1/3 de férias', ref: '1/3', valor: r2(ferias / 3), tipo: 'provento', explica: 'Um terço a mais sobre as férias, garantido pela Constituição.' });
    }

    // Salário-família (informado no TRCT)
    if (Number(r.salario_familia ?? 0) > 0) itens.push({ rotulo: 'Salário-família', ref: 'dependente', valor: r2(Number(r.salario_familia)), tipo: 'provento', explica: 'Cota por filho, paga junto com o salário (não tem INSS).' });

    // Art. 479 CLT: término antecipado do contrato a termo pelo empregador = metade dos dias que faltavam
    if (r.tipo === 'experiencia_antecipada_empregador' && r.fim_contrato) {
      const faltam = Math.max(0, diasEntre(desl, r.fim_contrato));
      if (faltam > 0) itens.push({ rotulo: 'Multa por sair antes do fim da experiência (art. 479)', ref: `${faltam} dias ÷ 2`, valor: r2(diaria * faltam / 2), tipo: 'provento', explica: `Faltavam ${faltam} dias para o contrato acabar em ${r.fim_contrato.split('-').reverse().join('/')}. A lei manda pagar metade: ${faltam / 2} dias × R$ ${br(diaria)}.` });
    }

    // Descontos
    const inssSaldo = inss(saldo, faixas);
    if (inssSaldo) itens.push({ rotulo: 'INSS sobre o saldo de salário', ref: 'tabela INSS', valor: inssSaldo, tipo: 'desconto', explica: 'Contribuição obrigatória ao INSS sobre os dias trabalhados. Férias e multa não têm INSS.' });
    if (!(dec2aPago > 0)) {
      const inss13 = inss(dec13, faixas);
      if (inss13) itens.push({ rotulo: 'INSS sobre o 13º', ref: 'tabela INSS', valor: inss13, tipo: 'desconto', explica: 'Contribuição obrigatória ao INSS sobre o 13º.' });
      if (pago1) itens.push({ rotulo: '1ª parcela do 13º já paga', ref: '20/11', valor: r2(pago1), tipo: 'desconto', explica: 'Ele já recebeu essa parte do 13º em 20/11, então sai do valor.' });
    }
    const adtoAuto = ((adtos ?? []) as any[]).filter((a) => a.funcionario_id === r.funcionario_id && !a.removido // eslint-disable-line @typescript-eslint/no-explicit-any
      && a.pagamentos?.status === 'pago' && String(a.pagamentos?.data_pagamento ?? '').slice(0, 7) === mesDesl).reduce((s, a) => s + Number(a.valor), 0);
    const adtoReal = Number(r.adiantamento_pago ?? 0) > 0 ? Number(r.adiantamento_pago) : adtoAuto;
    const adtoMes = opts.completa ? 0 : adtoReal;
    if (adtoMes) itens.push({ rotulo: 'Adiantamento de dezembro já pago', ref: '18/12', valor: r2(adtoMes), tipo: 'desconto', explica: 'A quinzena de dezembro (40% do salário) é paga em 18/12, então sai do saldo.' });

    const proventos = r2(itens.filter((i) => i.tipo === 'provento').reduce((s, i) => s + i.valor, 0));
    const descontos = r2(itens.filter((i) => i.tipo === 'desconto').reduce((s, i) => s + i.valor, 0));

    // FGTS (recolhido pela empresa, não sai no Pix do funcionário)
    const ccsF = ((ccs ?? []) as any[]).filter((c) => c.funcionario_id === r.funcionario_id && String(c.competencia).slice(0, 7) < mesDesl); // eslint-disable-line @typescript-eslint/no-explicit-any
    let baseAnt = ccsF.reduce((s, c) => s + Number(c.total_vencimentos_v ?? 0), 0);
    // Mês de admissão sem contracheque no sistema (ex.: outubro): estima pelos dias trabalhados
    if (adm && adm.slice(0, 7) < mesDesl && !ccsF.some((c) => String(c.competencia).slice(0, 7) === adm.slice(0, 7))) {
      const ultimo = new Date(Date.UTC(Number(adm.slice(0, 4)), Number(adm.slice(5, 7)), 0)).getUTCDate();
      baseAnt += diaria * Math.min(30, ultimo - dia(adm) + 1);
    }
    const baseResc = r2(saldo + dec13);
    const depositos = r2((baseAnt + baseResc) * 0.08);

    return {
      id: r.id, funcionarioId: r.funcionario_id, nome: f.nome ?? '—', funcao: f.funcao_nome ?? null, cpf: f.cpf ?? null, pix: f.pix ?? null,
      admissao: adm, desligamento: desl, fimContrato: r.fim_contrato, tipo: r.tipo, status: r.status, observacao: r.observacao,
      salario: sal, itens, proventos, descontos, liquidoCalculado: r2(proventos - descontos),
      trct: r.liquido_trct != null ? Number(r.liquido_trct) : null,
      adiantamentoPago: r2(adtoReal), decimo2aPago: r2(dec2aReal), decimo1aPago: r2(pago1),
      multaPorFora: r2(Number(r.multa_por_fora ?? 0)),
      liquido: r.liquido_trct != null ? r2(Number(r.liquido_trct) + Number(r.multa_por_fora ?? 0) + (opts.completa ? adtoReal + dec2aReal : 0)) : r2(proventos - descontos),
      // Multa de 40% só quando a empresa encerra antes do prazo; no término normal do contrato a prazo não há multa
      fgts: { baseMesesAnteriores: r2(baseAnt), baseRescisao: baseResc, depositos, multa40: r.tipo === 'experiencia_termino' || Number(r.multa_por_fora ?? 0) > 0 ? 0 : r2(depositos * 0.4), mes: r.fgts_mes != null ? Number(r.fgts_mes) : r2(baseResc * 0.08) },
    };
  });
}
