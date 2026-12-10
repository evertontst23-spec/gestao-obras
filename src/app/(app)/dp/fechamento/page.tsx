import { exigirPapel } from '@/lib/sessao';
import { Cabecalho, Cartao, Indicador, Selo, Vazio } from '@/components/ui';
import { AbasDP, mesAtual, nomeMes } from '@/components/AbasDP';
import { reais } from '@/lib/dominio';
import { BotaoImprimir } from '@/components/BotaoImprimir';
import { BaixarCSV } from '@/components/BaixarCSV';
import { ResumoWellington } from '@/components/ResumoWellington';
import Link from 'next/link';

export const metadata = { title: 'Fechamento mensal' };

const dataBr = (d: string | null) => d ? d.split('-').reverse().join('/') : '—';

// Regimes tributários
type Regime = 'simples' | 'presumido';
const ALIQ_FGTS = 0.08;

function aliquotasPatronais(regime: Regime) {
  if (regime === 'simples') {
    // Simples Nacional (Anexo IV construção civil) — INSS patronal normal, mas SEM
    // Terceiros e, em alguns casos, sem RAT. Para CAD como ME no Simples IV:
    // 20% INSS patronal, sem Terceiros (SENAI/SESI/INCRA/SEBRAE).
    // Se Anexo III (serviços), tudo já está embutido no DAS.
    return { inss: 0.20, rat: 0.03, terceiros: 0, rotulo: 'Simples Nacional (Anexo IV)' };
  }
  // Lucro Presumido / Real
  return { inss: 0.20, rat: 0.03, terceiros: 0.058, rotulo: 'Lucro Presumido / Real' };
}

type CcLinha = {
  funcionario_id: string;
  funcionario_nome: string;
  cpf: string | null;
  total_vencimentos_v: number;
  inss_v: number;
  adiantamento_v: number;
  liquido_v: number;
  saldo_a_pagar_v: number;
  pago_em: string | null;
  segurado_em: string | null;
  segurado_motivo: string | null;
  base_inss_v: number;
  base_fgts_v: number;
  rescisao: boolean;
  data_demissao: string | null;
  diferenca_retroativa_v: number;
  diferenca_retroativa_motivo: string | null;
};

type FuncAcordo = {
  id: string;
  nome: string;
  vinculo: string;
  salario_efetivo: number | null;
  data_admissao: string | null;
  data_demissao: string | null;
  empregador_nome?: string | null;
  empregador_tipo?: string | null;
  funcao_nome?: string | null;
  adto_20_11: number;
  dias_trabalhados: number;
  dias_do_mes: number;
  valor_mes: number;
};

export default async function Fechamento({ searchParams }: { searchParams: Promise<{ mes?: string; regime?: Regime }> }) {
  const sp = await searchParams;
  const { supabase } = await exigirPapel('admin', 'rh', 'financeiro');

  const regime: Regime = sp.regime === 'presumido' ? 'presumido' : 'simples';
  const aliq = aliquotasPatronais(regime);

  // Meses que têm contracheque
  const { data: compsRaw } = await supabase.from('contracheques').select('competencia');
  const compsUnicas = [...new Set((compsRaw ?? []).map((c) => c.competencia.slice(0, 7)))].sort().reverse();

  // mês padrão = o mais recente com contracheque; se não houver nenhum, mês atual
  const mes = sp.mes && /^\d{4}-\d{2}$/.test(sp.mes) ? sp.mes : (compsUnicas[0] ?? mesAtual());
  const compIni = `${mes}-01`;
  const [a, m] = mes.split('-').map(Number);
  const compFim = new Date(Date.UTC(a, m, 0)).toISOString().slice(0, 10);

  // 1) Pessoal CLT
  const { data: ccsRaw } = await supabase.from('v_contracheques').select('funcionario_id, funcionario_nome, cpf, total_vencimentos_v, inss_v, adiantamento_v, liquido_v, saldo_a_pagar_v, pago_em, segurado_em, segurado_motivo, base_inss_v, base_fgts_v, rescisao, data_demissao, diferenca_retroativa_v, diferenca_retroativa_motivo')
    .eq('competencia', compIni)
    .is('pago_em', null)
    .is('segurado_em', null)
    .order('funcionario_nome');
  const ccs = (ccsRaw ?? []) as CcLinha[];

  // Dados de pagamento (Pix + banco) dos funcionários CLT, para mostrar junto com as diferenças
  const mapPix = new Map<string, { pix: string | null; banco: string | null; cpf: string | null; nome: string | null }>();
  const cltIds = ccs.map((c) => c.funcionario_id).filter(Boolean);
  if (cltIds.length) {
    const { data: fns } = await supabase.from('funcionarios').select('id, nome, cpf, pix, banco').in('id', cltIds);
    (fns ?? []).forEach((f) => mapPix.set(f.id, { pix: f.pix, banco: f.banco, cpf: f.cpf, nome: f.nome }));
  }

  // Complementos retroativos para contrato/PJ/terceirizado (alimentação, acertos, bônus) — à parte do contracheque CLT
  type Complemento = { funcionario_id: string; funcionario_nome: string; cpf: string | null; pix: string | null; banco: string | null; valor: number; motivo: string | null; categoria: string };
  const { data: compRaw } = await supabase.from('fechamento_complementos')
    .select('funcionario_id, valor, motivo, categoria').eq('competencia', compIni).is('pago_em', null);
  const complementos: Complemento[] = [];
  if ((compRaw ?? []).length) {
    const cIds = (compRaw ?? []).map((c) => c.funcionario_id);
    const { data: fns } = await supabase.from('funcionarios').select('id, nome, cpf, pix, banco').in('id', cIds);
    const mapC = new Map((fns ?? []).map((f) => [f.id, f]));
    (compRaw ?? []).forEach((c) => {
      const f = mapC.get(c.funcionario_id);
      if (!f) return;
      complementos.push({
        funcionario_id: c.funcionario_id, funcionario_nome: f.nome,
        cpf: f.cpf, pix: f.pix, banco: f.banco,
        valor: Number(c.valor), motivo: c.motivo, categoria: c.categoria,
      });
    });
    complementos.sort((a, b) => a.funcionario_nome.localeCompare(b.funcionario_nome));
  }
  const totComplementos = complementos.reduce((s, c) => s + c.valor, 0);

  // 2) PJ, acordo (contrato) e terceirizados/parceiros (CAD paga 50% adto + 50% saldo)
  const { data: pjAcordo } = await supabase.from('v_funcionarios')
    .select('id, nome, vinculo, salario_efetivo, data_admissao, data_demissao, empregador_nome, empregador_tipo, funcao_nome')
    .filter('ativo', 'eq', true);
  const { data: pgtos } = await supabase.from('pagamentos').select('id').eq('tipo', 'adiantamento').eq('status', 'pago')
    .gte('data_pagamento', compIni).lte('data_pagamento', compFim);
  const pgIds = (pgtos ?? []).map((p) => p.id);
  const adtoPorFunc = new Map<string, number>();
  if (pgIds.length) {
    const { data: itens } = await supabase.from('pagamento_itens').select('funcionario_id, valor, removido').in('pagamento_id', pgIds);
    (itens ?? []).forEach((it) => {
      if (it.removido) return;
      adtoPorFunc.set(it.funcionario_id, (adtoPorFunc.get(it.funcionario_id) ?? 0) + Number(it.valor));
    });
  }
  // Saldo real informado pela parceira (quando difere do 60% teórico, por falta, DSR, benefícios etc.)
  // Procura um pagamento tipo 'saldo' do período (não cancelado); se achar, usa o valor do item como
  // saldo do funcionário em vez do cálculo automático valor_mes - adto.
  const { data: pgtosSaldo } = await supabase.from('pagamentos').select('id').eq('tipo', 'saldo').neq('status', 'cancelado')
    .eq('periodo_inicio', compIni).eq('periodo_fim', compFim);
  const pgSaldoIds = (pgtosSaldo ?? []).map((p) => p.id);
  const saldoInformadoPorFunc = new Map<string, number>();
  if (pgSaldoIds.length) {
    const { data: itens } = await supabase.from('pagamento_itens').select('funcionario_id, valor, removido').in('pagamento_id', pgSaldoIds);
    (itens ?? []).forEach((it) => {
      if (it.removido || !it.funcionario_id) return;
      saldoInformadoPorFunc.set(it.funcionario_id, (saldoInformadoPorFunc.get(it.funcionario_id) ?? 0) + Number(it.valor));
    });
  }
  const diasDoMes = new Date(Date.UTC(a, m, 0)).getUTCDate();
  const diasTrabalhados = (adm: string | null, dem: string | null) => {
    const inicio = adm && adm > compIni ? adm : compIni;
    const fim = dem && dem < compFim ? dem : compFim;
    if (inicio > compFim || fim < compIni) return 0;
    const d1 = new Date(inicio + 'T00:00:00Z');
    const d2 = new Date(fim + 'T00:00:00Z');
    return Math.floor((d2.getTime() - d1.getTime()) / 86400000) + 1;
  };
  // Regra de pagamento do pessoal terceirizado/parceira pela CAD:
  //   A2 Engenharia e Mundial — 40% adto dia 20 + 60% saldo dia 05
  //   IDERES e FÊNIX         — 50% adto dia 20 + 50% saldo dia 05
  const empresa40_60 = (emp: string | null | undefined) =>
    emp === 'A2 Engenharia' || emp === 'Mundial';
  const todosAcordos: FuncAcordo[] = (pjAcordo ?? []).map((f) => {
    const dias = diasTrabalhados(f.data_admissao, f.data_demissao);
    const salarioCheio = Number(f.salario_efetivo ?? 0);
    const adtoFunc = adtoPorFunc.get(f.id) ?? 0;
    const ehParceira = f.vinculo === 'clt_parceira' || f.vinculo === 'terceirizado';
    // Para PJ e contrato próprio da CAD: proporcional aos dias
    // Para terceirizado/parceira: cheio quando cadastrado, senão deriva do adto conforme a regra da empresa
    const fator = empresa40_60(f.empregador_nome) ? 0.40 : 0.50;
    const valorMes = ehParceira
      ? (salarioCheio > 0 ? salarioCheio : Math.round((adtoFunc / fator) * 100) / 100)
      : (dias >= diasDoMes ? salarioCheio : Math.round((salarioCheio * dias / diasDoMes) * 100) / 100);
    return {
      id: f.id, nome: f.nome, vinculo: f.vinculo,
      salario_efetivo: f.salario_efetivo,
      data_admissao: f.data_admissao, data_demissao: f.data_demissao,
      empregador_nome: f.empregador_nome, empregador_tipo: f.empregador_tipo, funcao_nome: f.funcao_nome,
      adto_20_11: adtoFunc,
      dias_trabalhados: dias, dias_do_mes: diasDoMes, valor_mes: valorMes,
    };
  });
  // Puxa IDs dos funcionários que já têm complemento retroativo (salário já está dentro do complemento)
  // pra NÃO duplicar na seção Contrato/PJ.
  const { data: compIds } = await supabase.from('fechamento_complementos')
    .select('funcionario_id').eq('competencia', compIni).is('pago_em', null);
  const idsComComplemento = new Set((compIds ?? []).map((c) => c.funcionario_id));

  // CAD: só PJ e Contrato ativos com dias no mês — exclui quem tem complemento retroativo (vai aparecer lá)
  const acordos: FuncAcordo[] = todosAcordos.filter((f) => (f.vinculo === 'pj' || f.vinculo === 'acordo') && f.dias_trabalhados > 0 && !idsComComplemento.has(f.id));
  // Terceirizados/parceiras: pagos pela CAD como adto quinzenal + saldo (só quem recebeu adto)
  const pessoalTerc: FuncAcordo[] = todosAcordos.filter((f) => (f.vinculo === 'clt_parceira' || f.vinculo === 'terceirizado') && f.adto_20_11 > 0);

  // Totais CLT
  const sumCLT = <K extends keyof CcLinha>(k: K) => ccs.reduce((s, l) => s + Number(l[k] ?? 0), 0);
  const cltBruto = sumCLT('total_vencimentos_v');
  const cltInss = sumCLT('inss_v');
  const cltAdto = sumCLT('adiantamento_v');
  // usa saldo_a_pagar_v (que vira 0 quando pago_em está preenchido) em vez do liquido_v puro
  const cltSaldo = sumCLT('saldo_a_pagar_v');
  const cltBaseInss = sumCLT('base_inss_v');
  const cltBaseFgts = sumCLT('base_fgts_v');
  // Diferenças retroativas — valores que a contabilidade NÃO colocou no contracheque oficial
  // (dias trabalhados antes da admissão formal) e que a CAD paga separadamente como complemento.
  // Os saldos CLT acima ficam intactos (serão pagos como a contabilidade calculou);
  // esses valores entram como linha à parte no total final.
  const diferencasRet = ccs.filter((l) => Number(l.diferenca_retroativa_v ?? 0) > 0);
  const totDifRet = diferencasRet.reduce((s, l) => s + Number(l.diferenca_retroativa_v ?? 0), 0);
  const fgtsEmpresa = cltBaseFgts * ALIQ_FGTS;
  const inssPatronal = cltBaseInss * aliq.inss;
  const rat = cltBaseInss * aliq.rat;
  const terceiros = cltBaseInss * aliq.terceiros;
  const inssPatronalTotal = inssPatronal + rat + terceiros;
  const gps = inssPatronalTotal + cltInss;

  // Totais PJ/Acordo/Terceiros
  const acordosPJ = acordos.filter((a) => a.vinculo === 'pj');
  const acordosAC = acordos.filter((a) => a.vinculo === 'acordo');
  // Saldo a pagar no fechamento: usa o valor do pagamento 'saldo' do período quando houver
  // (caso a parceira ou a contabilidade tenha informado um valor diferente do 60% teórico).
  // Caso contrário, saldo = valor do mês - adiantamento.
  const saldoAcordo = (f: FuncAcordo) => {
    const informado = saldoInformadoPorFunc.get(f.id);
    if (informado !== undefined) return informado;
    return Math.max(0, f.valor_mes - f.adto_20_11);
  };
  const temSaldoInformado = (f: FuncAcordo) => saldoInformadoPorFunc.has(f.id);
  const totPJbruto = acordosPJ.reduce((s, f) => s + f.valor_mes, 0);
  const totPJadto = acordosPJ.reduce((s, f) => s + f.adto_20_11, 0);
  const totPJsaldo = acordosPJ.reduce((s, f) => s + saldoAcordo(f), 0);
  const totACbruto = acordosAC.reduce((s, f) => s + f.valor_mes, 0);
  const totACadto = acordosAC.reduce((s, f) => s + f.adto_20_11, 0);
  const totACsaldo = acordosAC.reduce((s, f) => s + saldoAcordo(f), 0);
  // Terceirizados / parceiras — CAD paga 50% adto quinzenal + 50% saldo
  const totTCbruto = pessoalTerc.reduce((s, f) => s + f.valor_mes, 0);
  const totTCadto = pessoalTerc.reduce((s, f) => s + f.adto_20_11, 0);
  const totTCsaldo = pessoalTerc.reduce((s, f) => s + saldoAcordo(f), 0);

  const saidaCaixa = cltSaldo + totPJsaldo + totACsaldo + totTCsaldo + totDifRet + totComplementos + fgtsEmpresa + gps;

  const csvCab = ['Categoria', 'Empresa', 'Funcionário', 'CPF', 'Bruto / Salário', 'INSS empregado', 'Adto 20/11', 'Saldo a pagar 05/12'];
  const csv = [
    ...ccs.map((l) => ['CLT CAD', 'CAD', l.funcionario_nome, l.cpf ?? '', l.total_vencimentos_v, l.inss_v, l.adiantamento_v, l.liquido_v]),
    ...acordosPJ.map((f) => ['PJ', 'CAD', f.nome, '', Number(f.salario_efetivo ?? 0), 0, f.adto_20_11, saldoAcordo(f)]),
    ...acordosAC.map((f) => ['Contrato', 'CAD', f.nome, '', Number(f.salario_efetivo ?? 0), 0, f.adto_20_11, saldoAcordo(f)]),
    ...pessoalTerc.map((f) => ['Terceirizado/Parceira', f.empregador_nome ?? '', f.nome, '', Number(f.salario_efetivo ?? 0), 0, f.adto_20_11, saldoAcordo(f)]),
    ...diferencasRet.map((l) => ['Diferença retroativa', 'CAD', l.funcionario_nome, l.cpf ?? '', '', '', '', Number(l.diferenca_retroativa_v)]),
  ];

  return (
    <>
      <Cabecalho titulo="Fechamento mensal"
        sub="Consolidado do mês para o Wellington (quanto precisa chegar na conta da CAD para pagar tudo — líquidos de funcionários + encargos)."
        acoes={<BotaoImprimir rotulo="Imprimir / PDF" />} />
      <AbasDP atual="fech" mes={mes} />

      <div className="nao-imprimir mb-4 flex flex-wrap items-center gap-2 text-sm">
        <span className="font-semibold text-concreto-600">Mês:</span>
        {compsUnicas.map((c) => (
          <Link key={c} href={`/dp/fechamento?mes=${c}${regime !== 'simples' ? `&regime=${regime}` : ''}`} className={`rounded-md border px-3 py-1.5 text-sm font-semibold capitalize ${c === mes ? 'border-sinal-500 bg-sinal-500 text-white' : 'border-concreto-300 bg-superficie text-concreto-700 hover:border-sinal-400'}`}>{nomeMes(c)}</Link>))}
        <form className="flex items-center gap-1"><input type="month" name="mes" defaultValue={mes} className="entrada w-auto py-1.5" />{regime !== 'simples' && <input type="hidden" name="regime" value={regime} />}<button className="rounded-md border border-concreto-300 bg-superficie px-2 py-1.5 font-semibold">ir</button></form>
      </div>
      <div className="nao-imprimir mb-4 flex flex-wrap items-center gap-2 text-sm">
        <span className="font-semibold text-concreto-600">Regime tributário:</span>
        <Link href={`/dp/fechamento?mes=${mes}&regime=simples`} className={`rounded-md border px-3 py-1.5 text-sm font-semibold ${regime === 'simples' ? 'border-sinal-500 bg-sinal-500 text-white' : 'border-concreto-300 bg-superficie text-concreto-700 hover:border-sinal-400'}`}>Simples Nacional</Link>
        <Link href={`/dp/fechamento?mes=${mes}&regime=presumido`} className={`rounded-md border px-3 py-1.5 text-sm font-semibold ${regime === 'presumido' ? 'border-sinal-500 bg-sinal-500 text-white' : 'border-concreto-300 bg-superficie text-concreto-700 hover:border-sinal-400'}`}>Lucro Presumido</Link>
      </div>

      {/* ===== TOTAL DESTACADO ===== */}
      <Cartao titulo={`Total a transferir pelo Wellington — ${nomeMes(mes)}`} className="mb-5 border-2 border-ok-500">
        <div className="flex flex-wrap items-baseline gap-5">
          <div>
            <div className="text-4xl font-mono font-bold text-ok-700">{reais(saidaCaixa)}</div>
            <div className="text-xs text-concreto-500">pagamentos + encargos a recolher</div>
          </div>
          <div className="text-xs text-concreto-600 leading-relaxed">
            <div><b>Pagar aos funcionários (05/12):</b> {reais(cltSaldo + totPJsaldo + totACsaldo + totTCsaldo)}</div>
            {(totDifRet > 0 || totComplementos > 0) && <div><b>Diferenças retroativas a pagar à parte:</b> {reais(totDifRet + totComplementos)} <span className="text-concreto-500">(CLT + complementos contrato/PJ)</span></div>}
            <div><b>Recolher ao governo:</b> {reais(fgtsEmpresa + gps)} &nbsp; <span className="text-concreto-500">(regime: {aliq.rotulo})</span></div>
          </div>
        </div>
      </Cartao>

      {/* ===== RESUMO PARA WELLINGTON (interativo) ===== */}
      <Cartao titulo="Resumo para Wellington" className="mb-5">
        <ResumoWellington
          linhas={[
            { id: 'clt', rotulo: 'CLT CAD — saldos 05/12 (já descontado adto de 20/11)', pessoas: ccs.length, valor: cltSaldo, grupo: 'funcionarios' },
            { id: 'pj', rotulo: 'PJ — prestadores por contrato (Amanda, Gemerson, Samuel)', pessoas: acordosPJ.length, valor: totPJsaldo, grupo: 'funcionarios' },
            { id: 'acordo', rotulo: 'Contrato — Marcelo, Laércio, Gilvanido, João Vitor, Gêneson', pessoas: acordosAC.length, valor: totACsaldo, grupo: 'funcionarios' },
            { id: 'terceiros', rotulo: 'Terceirizados / Parceiras — A2 e Mundial 60% · IDERES e FÊNIX 50%', pessoas: pessoalTerc.length, valor: totTCsaldo, grupo: 'funcionarios' },
            ...(totDifRet + totComplementos > 0 ? [{ id: 'diferenca_ret', rotulo: 'Diferenças retroativas — complementos à parte (dias antes de 05/11 + alimentação de contrato/PJ)', pessoas: diferencasRet.length + complementos.length, valor: totDifRet + totComplementos, grupo: 'funcionarios' as const }] : []),
            { id: 'fgts', rotulo: 'FGTS (GRF) — 8% sobre base FGTS', valor: fgtsEmpresa, grupo: 'encargos' },
            { id: 'inss_patronal', rotulo: `INSS patronal (empresa) — ${((aliq.inss + aliq.rat + aliq.terceiros) * 100).toFixed(1)}% sobre base INSS${aliq.terceiros > 0 ? ' (patronal + RAT + terceiros)' : ' (patronal + RAT)'}`, valor: inssPatronalTotal, grupo: 'encargos' },
            { id: 'inss_empregado', rotulo: 'INSS empregado — descontado do funcionário na folha', valor: cltInss, grupo: 'encargos' },
          ]}
          adtoPago={cltAdto + totPJadto + totACadto}
          mes={mes}
        />
      </Cartao>

      {/* ===== DETALHE — tudo em <details> (expandir/recolher) ===== */}
      <details className="mb-3 rounded-lg border border-concreto-200 bg-superficie">
        <summary className="cursor-pointer select-none px-4 py-3 font-semibold text-concreto-800 hover:bg-concreto-50">
          ▸ Pessoal CLT &nbsp;<span className="text-xs font-normal text-concreto-500">{ccs.length} contracheque(s) — saldo {reais(cltSaldo)}</span>
        </summary>
        <div className="border-t border-concreto-200 p-4">
          <div className="mb-3 flex justify-end nao-imprimir">
            <BaixarCSV nome={`fechamento-${mes}`} cabecalho={csvCab} linhas={csv} />
          </div>
          <div className="overflow-x-auto">
            <table className="tabela whitespace-nowrap text-sm">
              <thead><tr>
                <th>Funcionário</th>
                <th className="text-right">Vencimentos</th>
                <th className="text-right">INSS empregado</th>
                <th className="text-right">Adto 20/11</th>
                <th className="text-right">Saldo 05/12</th>
              </tr></thead>
              <tbody>
                {ccs.map((l) => (
                  <tr key={l.funcionario_nome} className={l.rescisao ? 'bg-atencao-50/40' : ''}>
                    <td>
                      <b>{l.funcionario_nome}</b>
                      {l.rescisao && <> &nbsp;<Selo cor="bg-atencao-100 text-atencao-800">RESCISÃO</Selo></>}
                    </td>
                    <td className="text-right font-mono">{reais(l.total_vencimentos_v)}</td>
                    <td className="text-right font-mono text-atraso-700">{reais(l.inss_v)}</td>
                    <td className="text-right font-mono text-concreto-500">−{reais(l.adiantamento_v)}</td>
                    <td className="text-right font-mono font-bold text-ok-700">{reais(l.liquido_v)}</td>
                  </tr>
                ))}
                <tr className="bg-concreto-50 font-semibold">
                  <td>Totais CLT</td>
                  <td className="text-right font-mono">{reais(cltBruto)}</td>
                  <td className="text-right font-mono">{reais(cltInss)}</td>
                  <td className="text-right font-mono">−{reais(cltAdto)}</td>
                  <td className="text-right font-mono text-ok-700">{reais(cltSaldo)}</td>
                </tr>
              </tbody>
            </table>
          </div>
        </div>
      </details>

      <details className="mb-3 rounded-lg border border-concreto-200 bg-superficie">
        <summary className="cursor-pointer select-none px-4 py-3 font-semibold text-concreto-800 hover:bg-concreto-50">
          ▸ PJ (prestadores por contrato) &nbsp;<span className="text-xs font-normal text-concreto-500">{acordosPJ.length} pessoa(s) — saldo {reais(totPJsaldo)}</span>
        </summary>
        <div className="border-t border-concreto-200 p-4">
          <p className="mb-3 text-xs text-concreto-500">Sem CLT, sem INSS/FGTS da empresa. Valor do mês proporcional aos dias efetivamente prestados.</p>
          {!acordosPJ.length ? <Vazio>Ninguém na categoria PJ.</Vazio> : (
            <table className="tabela text-sm">
              <thead><tr>
                <th>Funcionário</th>
                <th className="text-right">Salário cheio</th>
                <th className="text-right">Dias no mês</th>
                <th className="text-right">Valor do mês</th>
                <th className="text-right">Adto 20/11</th>
                <th className="text-right">Saldo 05/12</th>
              </tr></thead>
              <tbody>
                {acordosPJ.map((f) => (
                  <tr key={f.id}>
                    <td>
                      <Link href={`/cadastros/funcionarios/${f.id}`} className="font-semibold text-sinal-700 hover:underline">{f.nome}</Link>
                      {f.data_admissao && f.data_admissao > compIni && (
                        <div className="text-xs text-concreto-500">adm. {dataBr(f.data_admissao)}</div>
                      )}
                    </td>
                    <td className="text-right font-mono text-xs text-concreto-500">{reais(Number(f.salario_efetivo ?? 0))}/mês</td>
                    <td className="text-right font-mono text-xs">
                      <b>{f.dias_trabalhados}</b> / {f.dias_do_mes}
                      {f.dias_trabalhados < f.dias_do_mes && <div className="text-concreto-500">proporcional</div>}
                    </td>
                    <td className="text-right font-mono">{reais(f.valor_mes)}</td>
                    <td className="text-right font-mono text-concreto-500">{f.adto_20_11 > 0 ? `−${reais(f.adto_20_11)}` : '—'}</td>
                    <td className="text-right font-mono font-bold text-ok-700">{reais(saldoAcordo(f))}</td>
                  </tr>
                ))}
                <tr className="bg-concreto-50 font-semibold">
                  <td colSpan={3}>Totais PJ</td>
                  <td className="text-right font-mono">{reais(totPJbruto)}</td>
                  <td className="text-right font-mono">−{reais(totPJadto)}</td>
                  <td className="text-right font-mono text-ok-700">{reais(totPJsaldo)}</td>
                </tr>
              </tbody>
            </table>
          )}
        </div>
      </details>

      <details className="mb-3 rounded-lg border border-concreto-200 bg-superficie">
        <summary className="cursor-pointer select-none px-4 py-3 font-semibold text-concreto-800 hover:bg-concreto-50">
          ▸ Contrato (pagamento combinado por fora) &nbsp;<span className="text-xs font-normal text-concreto-500">{acordosAC.length} pessoa(s) — saldo {reais(totACsaldo)}</span>
        </summary>
        <div className="border-t border-concreto-200 p-4">
          <p className="mb-3 text-xs text-concreto-500">Vigia Marcelo (Praça da Bandeira), Laércio Honório e contratos pontuais — proporcional aos dias trabalhados.</p>
          {!acordosAC.length ? <Vazio>Ninguém na categoria Contrato.</Vazio> : (
            <table className="tabela text-sm">
              <thead><tr>
                <th>Funcionário</th>
                <th className="text-right">Salário cheio</th>
                <th className="text-right">Dias no mês</th>
                <th className="text-right">Valor do mês</th>
                <th className="text-right">Adto 20/11</th>
                <th className="text-right">Saldo 05/12</th>
              </tr></thead>
              <tbody>
                {acordosAC.map((f) => (
                  <tr key={f.id}>
                    <td>
                      <Link href={`/cadastros/funcionarios/${f.id}`} className="font-semibold text-sinal-700 hover:underline">{f.nome}</Link>
                      {f.data_admissao && f.data_admissao > compIni && (
                        <div className="text-xs text-concreto-500">adm. {dataBr(f.data_admissao)}</div>
                      )}
                    </td>
                    <td className="text-right font-mono text-xs text-concreto-500">{reais(Number(f.salario_efetivo ?? 0))}/mês</td>
                    <td className="text-right font-mono text-xs">
                      <b>{f.dias_trabalhados}</b> / {f.dias_do_mes}
                      {f.dias_trabalhados < f.dias_do_mes && <div className="text-concreto-500">proporcional</div>}
                    </td>
                    <td className="text-right font-mono">{reais(f.valor_mes)}</td>
                    <td className="text-right font-mono text-concreto-500">{f.adto_20_11 > 0 ? `−${reais(f.adto_20_11)}` : '—'}</td>
                    <td className="text-right font-mono font-bold text-ok-700">{reais(saldoAcordo(f))}</td>
                  </tr>
                ))}
                <tr className="bg-concreto-50 font-semibold">
                  <td colSpan={3}>Totais Contrato</td>
                  <td className="text-right font-mono">{reais(totACbruto)}</td>
                  <td className="text-right font-mono">−{reais(totACadto)}</td>
                  <td className="text-right font-mono text-ok-700">{reais(totACsaldo)}</td>
                </tr>
              </tbody>
            </table>
          )}
        </div>
      </details>

      <details className="mb-3 rounded-lg border border-concreto-200 bg-superficie">
        <summary className="cursor-pointer select-none px-4 py-3 font-semibold text-concreto-800 hover:bg-concreto-50">
          ▸ Terceirizados / Parceiras &nbsp;<span className="text-xs font-normal text-concreto-500">{pessoalTerc.length} pessoa(s) — saldo {reais(totTCsaldo)}</span>
        </summary>
        <div className="border-t border-concreto-200 p-4">
          <p className="mb-3 text-xs text-concreto-500">
            CLT das empresas <b>A2 Engenharia, Mundial, IDERES e FÊNIX</b>. A CAD paga o <b>valor cheio (bruto), sem desconto</b> — INSS e FGTS são obrigação das empresas em que eles têm o vínculo CLT (lá na folha deles).<br/>
            Regra quinzenal: <b>A2 e Mundial</b> → 40% adto dia 20 + 60% saldo dia 05. <b>IDERES e FÊNIX</b> → 50% + 50%.
          </p>
          {!pessoalTerc.length ? <Vazio>Nenhum terceirizado/parceira com adto neste mês.</Vazio> : (
            <table className="tabela text-sm">
              <thead><tr>
                <th>Funcionário</th>
                <th>Empresa</th>
                <th>Função</th>
                <th className="text-right">Regra</th>
                <th className="text-right">Valor mensal</th>
                <th className="text-right">Adto 20/11</th>
                <th className="text-right">Saldo 05/12</th>
              </tr></thead>
              <tbody>
                {pessoalTerc.map((f) => {
                  const regra40 = empresa40_60(f.empregador_nome);
                  return (
                  <tr key={f.id}>
                    <td><Link href={`/cadastros/funcionarios/${f.id}`} className="font-semibold text-sinal-700 hover:underline">{f.nome}</Link></td>
                    <td className="text-xs">{f.empregador_nome}</td>
                    <td className="text-xs text-concreto-500">{f.funcao_nome}</td>
                    <td className="text-right text-xs text-concreto-500">{regra40 ? '40/60' : '50/50'}</td>
                    <td className="text-right font-mono">{reais(f.valor_mes)}</td>
                    <td className="text-right font-mono text-concreto-500">{f.adto_20_11 > 0 ? `−${reais(f.adto_20_11)}` : '—'}</td>
                    <td className="text-right font-mono font-bold text-ok-700">
                      {reais(saldoAcordo(f))}
                      {temSaldoInformado(f) && <Selo cor="bg-sinal-100 text-sinal-700">INFORMADO</Selo>}
                    </td>
                  </tr>
                  );
                })}
                <tr className="bg-concreto-50 font-semibold">
                  <td colSpan={4}>Totais Terceirizados / Parceiras</td>
                  <td className="text-right font-mono">{reais(totTCbruto)}</td>
                  <td className="text-right font-mono">−{reais(totTCadto)}</td>
                  <td className="text-right font-mono text-ok-700">{reais(totTCsaldo)}</td>
                </tr>
              </tbody>
            </table>
          )}
        </div>
      </details>

      {(totDifRet + totComplementos) > 0 && (
        <details className="mb-3 rounded-lg border-2 border-atencao-300 bg-atencao-50/40" open>
          <summary className="cursor-pointer select-none px-4 py-3 font-semibold text-atencao-800 hover:bg-atencao-50">
            ▸ Diferenças retroativas — pagar à parte &nbsp;<span className="text-xs font-normal text-atencao-700">{diferencasRet.length + complementos.length} pessoa(s) — complemento {reais(totDifRet + totComplementos)}</span>
          </summary>
          <div className="border-t border-atencao-300 p-4">
            <p className="mb-3 text-xs text-concreto-700">
              Estes valores <b>NÃO estão no contracheque oficial da contabilidade</b>. Os saldos CLT acima já são pagos como vieram no contracheque (valor que a contabilidade calculou com base em 05/11).
              Esses complementos cobrem os <b>dias trabalhados antes de 05/11</b> conforme a admissão real registrada no sistema — devem ser pagos à parte, por Pix direto do caixa CAD, como &quot;complemento salarial&quot; ou adiantamento retroativo.
            </p>
            <div className="overflow-x-auto">
              <table className="tabela whitespace-nowrap text-sm">
                <thead><tr>
                  <th>Funcionário</th>
                  <th>CPF</th>
                  <th className="text-right">Diferença a pagar</th>
                  <th>Chave Pix</th>
                  <th>Banco</th>
                  <th>Motivo</th>
                </tr></thead>
                <tbody>
                  {diferencasRet.map((l) => {
                    const dados = mapPix.get(l.funcionario_id);
                    const chave = dados?.pix ?? null;
                    const banco = dados?.banco ?? null;
                    return (
                      <tr key={l.funcionario_nome}>
                        <td><b>{l.funcionario_nome}</b></td>
                        <td className="font-mono text-xs text-concreto-600">{l.cpf ?? '—'}</td>
                        <td className="text-right font-mono font-bold text-atencao-800">{reais(Number(l.diferenca_retroativa_v))}</td>
                        <td className="font-mono text-xs">
                          {chave ? (
                            <span className="inline-flex items-center gap-1">
                              <span className="rounded bg-sinal-100 px-1.5 py-0.5 font-semibold text-sinal-800">{chave}</span>
                            </span>
                          ) : <span className="text-atraso-700">⚠ sem Pix</span>}
                        </td>
                        <td className="text-xs">{banco ?? <span className="text-concreto-400">não informado</span>}</td>
                        <td className="text-xs text-concreto-600">{l.diferenca_retroativa_motivo ?? '—'}</td>
                      </tr>
                    );
                  })}
                  {complementos.map((c) => (
                    <tr key={`comp-${c.funcionario_id}`} className="bg-sinal-50/30">
                      <td><b>{c.funcionario_nome}</b> <Selo cor="bg-sinal-100 text-sinal-800">{c.categoria === 'acordo' ? 'CONTRATO' : c.categoria.toUpperCase()}</Selo></td>
                      <td className="font-mono text-xs text-concreto-600">{c.cpf ?? '—'}</td>
                      <td className="text-right font-mono font-bold text-atencao-800">{reais(c.valor)}</td>
                      <td className="font-mono text-xs">
                        {c.pix ? <span className="rounded bg-sinal-100 px-1.5 py-0.5 font-semibold text-sinal-800">{c.pix}</span> : <span className="text-atraso-700">⚠ sem Pix</span>}
                      </td>
                      <td className="text-xs">{c.banco ?? <span className="text-concreto-400">não informado</span>}</td>
                      <td className="text-xs text-concreto-600">{c.motivo ?? '—'}</td>
                    </tr>
                  ))}
                  <tr className="bg-atencao-100 font-semibold">
                    <td colSpan={2}>Total diferenças retroativas</td>
                    <td className="text-right font-mono text-atencao-900">{reais(totDifRet + totComplementos)}</td>
                    <td colSpan={3} className="text-xs text-concreto-600">
                      {(() => {
                        const semPix = diferencasRet.filter((l) => !mapPix.get(l.funcionario_id)?.pix).length
                          + complementos.filter((c) => !c.pix).length;
                        return semPix > 0 ? `⚠ ${semPix} pessoa(s) sem Pix cadastrado` : 'Todos têm Pix cadastrado';
                      })()}
                    </td>
                  </tr>
                </tbody>
              </table>
            </div>

            <div className="nao-imprimir mt-4 rounded-lg border-2 border-sinal-400 bg-sinal-50/50 p-3">
              <div className="mb-2 flex items-start gap-3">
                <div className="text-xl">📥</div>
                <div className="flex-1">
                  <div className="font-semibold text-concreto-800">Gerar planilha C6 — só das diferenças retroativas</div>
                  <p className="mt-1 text-xs text-concreto-600">
                    Baixa a planilha de Pix em massa (modelo oficial do C6) só com os complementos retroativos.
                    Use essa planilha para fazer os Pix direto no app do C6 Bank.
                  </p>
                </div>
              </div>
              <div className="mt-2 flex flex-wrap items-end gap-3">
                <a href={`/dp/fechamento/c6?mes=${mes}&data=${encodeURIComponent(new Date(Date.UTC(a, m, 5)).toISOString().slice(8, 10) + '/' + String(m + 1).padStart(2, '0') + '/' + a)}&cats=diferenca_ret`}
                  className="rounded-md border border-sinal-600 bg-sinal-600 px-4 py-2 text-sm font-semibold text-white transition hover:bg-sinal-700">
                  Baixar planilha C6 — só diferenças (.xlsx)
                </a>
                <span className="text-xs text-concreto-600">Data padrão: dia 05/{String(m + 1).padStart(2, '0')}. Pode alterar depois de gerar.</span>
              </div>
            </div>
          </div>
        </details>
      )}

      <details className="mb-3 rounded-lg border border-concreto-200 bg-superficie">
        <summary className="cursor-pointer select-none px-4 py-3 font-semibold text-concreto-800 hover:bg-concreto-50">
          ▸ Encargos a recolher (CLT — empresa) &nbsp;<span className="text-xs font-normal text-concreto-500">FGTS {reais(fgtsEmpresa)} · GPS {reais(gps)}</span>
        </summary>
        <div className="border-t border-concreto-200 p-4">
          <p className="mb-3 text-xs text-concreto-500">
            Encargos PATRONAIS da CAD — só incide sobre os <b>{ccs.length} CLT próprios da CAD</b>. PJ, Contrato e Terceirizados/Parceiras <b>não geram encargo pra CAD</b> (os CLT terceirizados têm encargos pagos pela A2, Mundial, IDERES ou FÊNIX, lá na folha deles).<br/>
            Regime tributário atual: <b>{aliq.rotulo}</b>.
          </p>
          <table className="tabela text-sm">
            <thead><tr><th>Item</th><th className="text-right">Base</th><th className="text-right">Alíquota</th><th className="text-right">Valor</th></tr></thead>
            <tbody>
              <tr>
                <td><b>FGTS</b> (GRF)</td>
                <td className="text-right font-mono">{reais(cltBaseFgts)}</td>
                <td className="text-right font-mono">8,0%</td>
                <td className="text-right font-mono font-bold">{reais(fgtsEmpresa)}</td>
              </tr>
              <tr>
                <td>INSS patronal</td>
                <td className="text-right font-mono">{reais(cltBaseInss)}</td>
                <td className="text-right font-mono">{(aliq.inss * 100).toFixed(1)}%</td>
                <td className="text-right font-mono">{reais(inssPatronal)}</td>
              </tr>
              <tr>
                <td>RAT — risco acidente (construção)</td>
                <td className="text-right font-mono">{reais(cltBaseInss)}</td>
                <td className="text-right font-mono">{(aliq.rat * 100).toFixed(1)}%</td>
                <td className="text-right font-mono">{reais(rat)}</td>
              </tr>
              {aliq.terceiros > 0 ? (
                <tr>
                  <td>Terceiros (SENAI, SESI, INCRA, SEBRAE…)</td>
                  <td className="text-right font-mono">{reais(cltBaseInss)}</td>
                  <td className="text-right font-mono">{(aliq.terceiros * 100).toFixed(1)}%</td>
                  <td className="text-right font-mono">{reais(terceiros)}</td>
                </tr>
              ) : (
                <tr className="text-concreto-400">
                  <td><s>Terceiros (SENAI, SESI, INCRA, SEBRAE)</s></td>
                  <td className="text-right"></td>
                  <td className="text-right">—</td>
                  <td className="text-right">isento no Simples</td>
                </tr>
              )}
              <tr className="bg-concreto-50 font-semibold">
                <td>INSS empregado (já descontado do funcionário)</td>
                <td className="text-right font-mono">—</td>
                <td className="text-right font-mono">—</td>
                <td className="text-right font-mono">{reais(cltInss)}</td>
              </tr>
              <tr className="bg-ok-50 font-bold">
                <td><b>INSS (GPS)</b> — patronal + RAT{aliq.terceiros > 0 ? ' + terceiros' : ''} + empregado</td>
                <td colSpan={2}></td>
                <td className="text-right font-mono">{reais(gps)}</td>
              </tr>
            </tbody>
          </table>
        </div>
      </details>

      <div className="mt-5 rounded-md bg-concreto-50 px-3 py-2 text-xs text-concreto-700">
        <b>Sobre o regime tributário:</b> escolha acima qual regime a contabilidade usa para a CAD. <b>Simples Nacional</b> dispensa a contribuição ao Sistema S (SENAI/SESI/INCRA/SEBRAE — os 5,8% de &quot;Terceiros&quot;). <b>Lucro Presumido/Real</b> cobra os 5,8% cheios. O FGTS (8%) e o INSS do empregado são iguais nos dois regimes. Nada disso aparece no contracheque do funcionário — são encargos da empresa.
      </div>
    </>
  );
}
