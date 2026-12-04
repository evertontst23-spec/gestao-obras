import { exigirPapel } from '@/lib/sessao';
import { Cabecalho, Cartao, Indicador, Selo, Vazio } from '@/components/ui';
import { AbasDP, mesAtual, nomeMes } from '@/components/AbasDP';
import { reais } from '@/lib/dominio';
import { BotaoImprimir } from '@/components/BotaoImprimir';
import { BaixarCSV } from '@/components/BaixarCSV';
import Link from 'next/link';

export const metadata = { title: 'Fechamento mensal' };

const dataBr = (d: string | null) => d ? d.split('-').reverse().join('/') : '—';

// Alíquotas padrão de encargos patronais da construção civil
const ALIQ_FGTS = 0.08;             // 8%
const ALIQ_INSS_PATRONAL = 0.20;    // 20%
const ALIQ_RAT = 0.03;              // 3% (construção civil CNAE 4120-4)
const ALIQ_TERCEIROS = 0.058;       // 5,8% (sistema S)
const ALIQ_PATRONAL_TOTAL = ALIQ_INSS_PATRONAL + ALIQ_RAT + ALIQ_TERCEIROS; // 28,8%

type CcLinha = {
  funcionario_nome: string;
  cpf: string | null;
  total_vencimentos_v: number;
  inss_v: number;
  adiantamento_v: number;
  liquido_v: number;
  base_inss_v: number;
  base_fgts_v: number;
  rescisao: boolean;
  data_demissao: string | null;
};

type FuncAcordo = {
  id: string;
  nome: string;
  vinculo: string;
  salario_efetivo: number | null;
  data_admissao: string | null;
  data_demissao: string | null;
  adto_20_11: number;
  dias_trabalhados: number; // no mês da competência
  dias_do_mes: number;
  valor_mes: number; // salário proporcional aos dias trabalhados
};

export default async function Fechamento({ searchParams }: { searchParams: Promise<{ mes?: string }> }) {
  const sp = await searchParams;
  const { supabase } = await exigirPapel('admin', 'rh', 'financeiro');

  const mes = sp.mes && /^\d{4}-\d{2}$/.test(sp.mes) ? sp.mes : mesAtual();
  const compIni = `${mes}-01`;
  const [a, m] = mes.split('-').map(Number);
  const compFim = new Date(Date.UTC(a, m, 0)).toISOString().slice(0, 10);

  // 1) Pessoal CLT (da aba Contracheques)
  const { data: ccsRaw } = await supabase.from('v_contracheques').select('funcionario_nome, cpf, total_vencimentos_v, inss_v, adiantamento_v, liquido_v, base_inss_v, base_fgts_v, rescisao, data_demissao').eq('competencia', compIni).order('funcionario_nome');
  const ccs = (ccsRaw ?? []) as CcLinha[];

  // 2) Pessoal PJ e acordo
  const { data: pjAcordo } = await supabase.from('v_funcionarios')
    .select('id, nome, vinculo, salario_efetivo, data_admissao, data_demissao').in('vinculo', ['pj', 'acordo'])
    .filter('empregador_nome', 'ilike', 'CAD%').order('vinculo').order('nome');
  // Adto deles no mês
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
  // Calcula dias trabalhados proporcionais à competência (PJ/acordo não recebem
  // mês cheio se começaram ou saíram no meio do mês)
  const diasDoMes = new Date(Date.UTC(a, m, 0)).getUTCDate();
  const diasTrabalhados = (adm: string | null, dem: string | null) => {
    const inicio = adm && adm > compIni ? adm : compIni;
    const fim = dem && dem < compFim ? dem : compFim;
    if (inicio > compFim || fim < compIni) return 0;
    const d1 = new Date(inicio + 'T00:00:00Z');
    const d2 = new Date(fim + 'T00:00:00Z');
    return Math.floor((d2.getTime() - d1.getTime()) / 86400000) + 1;
  };
  const acordos: FuncAcordo[] = (pjAcordo ?? []).map((f) => {
    const dias = diasTrabalhados(f.data_admissao, f.data_demissao);
    const salarioCheio = Number(f.salario_efetivo ?? 0);
    const valorMes = dias >= diasDoMes ? salarioCheio : Math.round((salarioCheio * dias / diasDoMes) * 100) / 100;
    return {
      id: f.id, nome: f.nome, vinculo: f.vinculo,
      salario_efetivo: f.salario_efetivo,
      data_admissao: f.data_admissao, data_demissao: f.data_demissao,
      adto_20_11: adtoPorFunc.get(f.id) ?? 0,
      dias_trabalhados: dias, dias_do_mes: diasDoMes, valor_mes: valorMes,
    };
  }).filter((a) => a.dias_trabalhados > 0); // esconde quem não trabalhou nenhum dia do mês

  // === Totais CLT ===
  const sumCLT = <K extends keyof CcLinha>(k: K) => ccs.reduce((s, l) => s + Number(l[k] ?? 0), 0);
  const cltBruto = sumCLT('total_vencimentos_v');
  const cltInss = sumCLT('inss_v');
  const cltAdto = sumCLT('adiantamento_v');
  const cltSaldo = sumCLT('liquido_v');
  const cltBaseInss = sumCLT('base_inss_v');
  const cltBaseFgts = sumCLT('base_fgts_v');
  const fgtsEmpresa = cltBaseFgts * ALIQ_FGTS;
  const inssPatronal = cltBaseInss * ALIQ_INSS_PATRONAL;
  const rat = cltBaseInss * ALIQ_RAT;
  const terceiros = cltBaseInss * ALIQ_TERCEIROS;
  const inssPatronalTotal = inssPatronal + rat + terceiros;
  const gps = inssPatronalTotal + cltInss; // GPS consolidada = patronal + empregado

  // === Totais PJ/Acordo ===
  const acordosPJ = acordos.filter((a) => a.vinculo === 'pj');
  const acordosAC = acordos.filter((a) => a.vinculo === 'acordo');
  const saldoAcordo = (f: FuncAcordo) => Math.max(0, f.valor_mes - f.adto_20_11);
  const totPJbruto = acordosPJ.reduce((s, f) => s + f.valor_mes, 0);
  const totPJadto = acordosPJ.reduce((s, f) => s + f.adto_20_11, 0);
  const totPJsaldo = acordosPJ.reduce((s, f) => s + saldoAcordo(f), 0);
  const totACbruto = acordosAC.reduce((s, f) => s + f.valor_mes, 0);
  const totACadto = acordosAC.reduce((s, f) => s + f.adto_20_11, 0);
  const totACsaldo = acordosAC.reduce((s, f) => s + saldoAcordo(f), 0);

  // === TOTAL GERAL — saída de caixa do fechamento ===
  const saidaCaixa = cltSaldo + totPJsaldo + totACsaldo + fgtsEmpresa + gps;

  const csvCab = ['Categoria', 'Funcionário', 'CPF', 'Bruto / Salário', 'INSS empregado', 'Adto 20/11', 'Saldo a pagar 05/12'];
  const csv = [
    ...ccs.map((l) => ['CLT', l.funcionario_nome, l.cpf ?? '', l.total_vencimentos_v, l.inss_v, l.adiantamento_v, l.liquido_v]),
    ...acordosPJ.map((f) => ['PJ', f.nome, '', Number(f.salario_efetivo ?? 0), 0, f.adto_20_11, saldoAcordo(f)]),
    ...acordosAC.map((f) => ['Acordo', f.nome, '', Number(f.salario_efetivo ?? 0), 0, f.adto_20_11, saldoAcordo(f)]),
  ];

  return (
    <>
      <Cabecalho titulo="Fechamento mensal"
        sub="Consolidado do mês para enviar ao sócio (quanto precisa chegar na conta para pagar a folha completa — líquidos + encargos)."
        acoes={<BotaoImprimir rotulo="Imprimir / PDF" />} />
      <AbasDP atual="fech" mes={mes} />

      <div className="nao-imprimir mb-4 flex items-center gap-2 text-sm">
        <span className="font-semibold text-concreto-600">Mês:</span>
        <form className="flex items-center gap-1"><input type="month" name="mes" defaultValue={mes} className="entrada w-auto py-1.5" /><button className="rounded-md border border-concreto-300 bg-superficie px-2 py-1.5 font-semibold">ir</button></form>
      </div>

      {/* Total geral — card de destaque */}
      <Cartao titulo={`Total a transferir para o fechamento de ${nomeMes(mes)}`} className="mb-5">
        <div className="flex flex-wrap items-baseline gap-5">
          <div>
            <div className="text-4xl font-mono font-bold text-ok-700">{reais(saidaCaixa)}</div>
            <div className="text-xs text-concreto-500">pagamentos + encargos a recolher</div>
          </div>
          <div className="text-xs text-concreto-600 leading-relaxed">
            <div><b>Para pagar aos funcionários (05/12):</b> {reais(cltSaldo + totPJsaldo + totACsaldo)}</div>
            <div className="pl-3 text-concreto-500">· CLT (líquidos): {reais(cltSaldo)} &nbsp; · PJ: {reais(totPJsaldo)} &nbsp; · Acordo: {reais(totACsaldo)}</div>
            <div className="mt-1"><b>Para recolher ao governo:</b> {reais(fgtsEmpresa + gps)}</div>
            <div className="pl-3 text-concreto-500">· FGTS (GRF): {reais(fgtsEmpresa)} &nbsp; · INSS (GPS): {reais(gps)}</div>
          </div>
        </div>
      </Cartao>

      <div className="mb-5 grid grid-cols-2 gap-3 md:grid-cols-4">
        <Indicador rotulo="CLT — contracheques" valor={`${ccs.length}`} />
        <Indicador rotulo="PJ" valor={`${acordosPJ.length}`} />
        <Indicador rotulo="Acordo" valor={`${acordosAC.length}`} />
        <Indicador rotulo="Total de pessoas" valor={ccs.length + acordosPJ.length + acordosAC.length} />
      </div>

      {/* Pessoal CLT */}
      <Cartao titulo={`CLT — 26 contracheques da contabilidade (${nomeMes(mes)})`} className="mb-5">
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
                  <td><b>{l.funcionario_nome}</b>{l.rescisao && <> &nbsp;<Selo cor="bg-atencao-100 text-atencao-800">RESCISÃO</Selo></>}</td>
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
      </Cartao>

      {/* PJ */}
      <Cartao titulo={`PJ — ${acordosPJ.length} pessoa(s)`} className="mb-5">
        <p className="mb-3 text-xs text-concreto-500">Prestadores de serviço (sem CLT, sem INSS/FGTS da empresa). O valor do mês é proporcional aos dias efetivamente prestados — quem começou ou saiu no meio do mês recebe só pelos dias trabalhados.</p>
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
      </Cartao>

      {/* Acordo */}
      <Cartao titulo={`Acordo — ${acordosAC.length} pessoa(s)`} className="mb-5">
        <p className="mb-3 text-xs text-concreto-500">Vigia Marcelo (Praça da Bandeira) e Laércio Honório — pagamento combinado por fora da folha CLT. Também proporcional aos dias trabalhados quando houver admissão no meio do mês.</p>
        {!acordosAC.length ? <Vazio>Ninguém na categoria Acordo.</Vazio> : (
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
                <td colSpan={3}>Totais Acordo</td>
                <td className="text-right font-mono">{reais(totACbruto)}</td>
                <td className="text-right font-mono">−{reais(totACadto)}</td>
                <td className="text-right font-mono text-ok-700">{reais(totACsaldo)}</td>
              </tr>
            </tbody>
          </table>
        )}
      </Cartao>

      {/* Encargos empresa */}
      <Cartao titulo="Encargos a recolher (CLT — empresa)" className="mb-5">
        <p className="mb-3 text-xs text-concreto-500">Calculado em cima das bases dos contracheques CLT. Alíquotas padrão da construção civil (CNAE 4120-4). Se a contabilidade usar outras alíquotas, confira com ela.</p>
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
              <td className="text-right font-mono">20,0%</td>
              <td className="text-right font-mono">{reais(inssPatronal)}</td>
            </tr>
            <tr>
              <td>RAT — risco acidente de trabalho (construção)</td>
              <td className="text-right font-mono">{reais(cltBaseInss)}</td>
              <td className="text-right font-mono">3,0%</td>
              <td className="text-right font-mono">{reais(rat)}</td>
            </tr>
            <tr>
              <td>Terceiros (SENAI, SESI, INCRA, SEBRAE…)</td>
              <td className="text-right font-mono">{reais(cltBaseInss)}</td>
              <td className="text-right font-mono">5,8%</td>
              <td className="text-right font-mono">{reais(terceiros)}</td>
            </tr>
            <tr className="bg-concreto-50 font-semibold">
              <td>INSS empregado (já descontado do funcionário)</td>
              <td className="text-right font-mono">—</td>
              <td className="text-right font-mono">—</td>
              <td className="text-right font-mono">{reais(cltInss)}</td>
            </tr>
            <tr className="bg-ok-50 font-bold">
              <td><b>INSS (GPS)</b> — patronal + RAT + terceiros + empregado</td>
              <td colSpan={2}></td>
              <td className="text-right font-mono">{reais(gps)}</td>
            </tr>
          </tbody>
        </table>
      </Cartao>

      {/* Consolidado final — resumo a enviar */}
      <Cartao titulo="Resumo para o sócio" className="mb-5 border-2 border-ok-500">
        <table className="tabela text-sm">
          <thead><tr><th>O que vai ser pago</th><th className="text-right">Valor</th></tr></thead>
          <tbody>
            <tr><td>Saldos CLT (05/12) — {ccs.length} pessoas</td><td className="text-right font-mono">{reais(cltSaldo)}</td></tr>
            <tr><td>PJ — {acordosPJ.length} pessoa(s)</td><td className="text-right font-mono">{reais(totPJsaldo)}</td></tr>
            <tr><td>Acordo — {acordosAC.length} pessoa(s)</td><td className="text-right font-mono">{reais(totACsaldo)}</td></tr>
            <tr><td>FGTS (GRF)</td><td className="text-right font-mono">{reais(fgtsEmpresa)}</td></tr>
            <tr><td>INSS (GPS)</td><td className="text-right font-mono">{reais(gps)}</td></tr>
            <tr className="bg-ok-50 text-base font-bold">
              <td>TOTAL — valor que precisa chegar na conta</td>
              <td className="text-right font-mono text-ok-700">{reais(saidaCaixa)}</td>
            </tr>
          </tbody>
        </table>
        <p className="mt-3 text-xs text-concreto-500">
          Adto de 20/11 já pago: <b>{reais(cltAdto + totPJadto + totACadto)}</b>. Esse valor <b>não</b> entra no total acima porque já saiu.
        </p>
      </Cartao>

      <p className="text-xs text-concreto-500">
        Alíquotas de encargos CNAE 4120-4 (Obras de engenharia civil): FGTS 8% · INSS patronal 20% · RAT 3% · Terceiros 5,8% = 36,8% sobre a base. IRRF não entra porque, nessa faixa salarial, a base IRRF dos funcionários é isenta ou retida pela contabilidade.
      </p>
    </>
  );
}
