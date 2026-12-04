import { exigirPapel } from '@/lib/sessao';
import { Cabecalho, Cartao, Indicador, Selo, Vazio } from '@/components/ui';
import { AbasDP, mesAtual, nomeMes } from '@/components/AbasDP';
import { reais } from '@/lib/dominio';
import { BotaoImprimir } from '@/components/BotaoImprimir';
import { BaixarCSV } from '@/components/BaixarCSV';
import Link from 'next/link';

export const metadata = { title: 'Contracheques' };

type LinhaCC = {
  id: string;
  funcionario_id: string;
  funcionario_nome: string;
  cpf: string | null;
  competencia: string;
  admissao_contracheque: string | null;
  admissao_sistema: string | null;
  data_demissao: string | null;
  codigo_contab: number | null;
  rescisao: boolean;
  horas_normais_h: number; horas_normais_v: number;
  horas_noturnas_h: number; horas_noturnas_v: number;
  horas_extras_h: number; horas_extras_v: number;
  reflexo_extras_v: number;
  adicional_noturno_h: number; adicional_noturno_v: number;
  reflexo_adic_noturno_v: number;
  salario_familia_v: number;
  atestado_h: number; atestado_v: number;
  outros_vencimentos_v: number;
  saldo_salario_v: number; decimo_rescisao_v: number;
  ferias_rescisao_v: number; terco_ferias_rescisao_v: number;
  descontos_rescisao_v: number;
  inss_pct: number; inss_v: number;
  irrf_pct: number; irrf_v: number;
  outros_descontos_v: number;
  total_vencimentos_v: number;
  total_descontos_v: number;
  liquido_v: number;
  base_inss_v: number; base_fgts_v: number; fgts_v: number;
  salario_sistema: number;
  adto_pago_v: number;
  adiantamento_v: number;
  saldo_a_pagar_v: number;
  divergencia_admissao: boolean;
  observacoes: string | null;
};

const horas = (h: number) => {
  if (!h) return '—';
  const inteiro = Math.floor(h);
  const minutos = Math.round((h - inteiro) * 60);
  return `${inteiro}:${String(minutos).padStart(2, '0')}`;
};

const dataBr = (d: string | null) => d ? d.split('-').reverse().join('/') : '—';

export default async function Contracheques({ searchParams }: { searchParams: Promise<{ mes?: string }> }) {
  const sp = await searchParams;
  const { supabase } = await exigirPapel('admin', 'rh', 'financeiro');

  const mes = sp.mes && /^\d{4}-\d{2}$/.test(sp.mes) ? sp.mes : mesAtual();
  const compInicio = `${mes}-01`;

  const [{ data: ccs }, { data: meses }] = await Promise.all([
    supabase.from('v_contracheques').select('*').eq('competencia', compInicio).order('funcionario_nome'),
    supabase.from('contracheques').select('competencia'),
  ]);

  const linhas = (ccs ?? []) as LinhaCC[];
  const compsUnicas = [...new Set((meses ?? []).map((m) => m.competencia.slice(0, 7)))].sort().reverse();

  const sum = (campo: keyof LinhaCC) => linhas.reduce((s, l) => s + (Number(l[campo]) || 0), 0);
  const totVenc = sum('total_vencimentos_v');
  const totInss = sum('inss_v');
  const totAdtoCC = sum('adiantamento_v'); // adto DENTRO do contracheque (cód. 981)
  const totLiq = sum('liquido_v'); // já é o saldo final quando adto está no contracheque
  const totAdtoSistema = sum('adto_pago_v'); // adto do sistema (confronto)
  const divergAdmissao = linhas.filter((l) => l.divergencia_admissao).length;
  const divergAdto = linhas.filter((l) => l.adiantamento_v > 0 && Math.abs(Number(l.adiantamento_v) - Number(l.adto_pago_v)) > 0.5).length;
  const rescisoes = linhas.filter((l) => l.rescisao);

  const csvCab = ['Cód', 'Funcionário', 'CPF', 'Adm. contracheque', 'Adm. sistema', 'HN(h)', 'HN(R$)', 'HNot(h)', 'HNot(R$)', 'Ad.Not(R$)', 'Refl.Not(R$)', 'HE70(h)', 'HE70(R$)', 'Refl.Extras(R$)', 'Sal.Família(R$)', 'Atestado(h)', 'Atestado(R$)', 'Total Venc.', 'INSS %', 'INSS R$', 'Adto (contracheque)', 'Líquido (saldo 05/12)', 'Adto 20/11 (sistema)'];
  const csv = linhas.map((l) => [l.codigo_contab, l.funcionario_nome, l.cpf ?? '', dataBr(l.admissao_contracheque), dataBr(l.admissao_sistema), l.horas_normais_h, l.horas_normais_v, l.horas_noturnas_h, l.horas_noturnas_v, l.adicional_noturno_v, l.reflexo_adic_noturno_v, l.horas_extras_h, l.horas_extras_v, l.reflexo_extras_v, l.salario_familia_v, l.atestado_h, l.atestado_v, l.total_vencimentos_v, l.inss_pct, l.inss_v, l.adiantamento_v, l.liquido_v, l.adto_pago_v]);

  return (
    <>
      <Cabecalho titulo="Contracheques" sub="Contracheques recebidos da contabilidade — por competência, com confronto do que foi pago no adiantamento quinzenal."
        acoes={<BotaoImprimir rotulo="Imprimir / PDF" />} />
      <AbasDP atual="contra" mes={mes} />

      <div className="nao-imprimir mb-4 flex flex-wrap items-center gap-2 text-sm">
        <span className="font-semibold text-concreto-600">Mês:</span>
        {compsUnicas.map((c) => (
          <Link key={c} href={`/dp/contracheques?mes=${c}`} className={`rounded-md border px-3 py-1.5 text-sm font-semibold capitalize ${c === mes ? 'border-sinal-500 bg-sinal-500 text-white' : 'border-concreto-300 bg-superficie text-concreto-700 hover:border-sinal-400'}`}>{nomeMes(c)}</Link>))}
        <form className="flex items-center gap-1"><input type="month" name="mes" defaultValue={mes} className="entrada w-auto py-1.5" /><button className="rounded-md border border-concreto-300 bg-superficie px-2 py-1.5 font-semibold">ir</button></form>
      </div>

      {!linhas.length ? <Vazio>Nenhum contracheque cadastrado para {nomeMes(mes)}.</Vazio> : (
        <>
          <div className="mb-5 grid grid-cols-2 gap-3 md:grid-cols-5">
            <Indicador rotulo="Contracheques" valor={`${linhas.length}${rescisoes.length ? ` · ${rescisoes.length} rescisão` : ''}`} />
            <Indicador rotulo="Total vencimentos" valor={reais(totVenc)} />
            <Indicador rotulo="INSS" valor={reais(totInss)} tom="atencao" />
            <Indicador rotulo="Adto (contracheque)" valor={reais(totAdtoCC)} tom="atencao" />
            <Indicador rotulo="Saldo a pagar 05/12" valor={reais(totLiq)} tom="ok" />
          </div>

          <Cartao titulo="Saldo real a pagar em 05/12" className="mb-5">
            <p className="mb-3 text-sm text-concreto-600">
              A contabilidade já lançou o adto de 20/11 como desconto no contracheque (código 981 DESC.ADIANT.SALARIAL). O <b>líquido do contracheque já é o saldo final</b> a sair do caixa em 05/12.
            </p>
            <div className="flex items-baseline gap-4">
              <div className="text-3xl font-mono font-bold text-ok-700">{reais(totLiq)}</div>
              <div className="text-sm text-concreto-500">= {reais(totVenc)} venc − {reais(totInss)} INSS − {reais(totAdtoCC)} adto</div>
            </div>
          </Cartao>

          {divergAdmissao > 0 && (
            <div className="nao-imprimir mb-3 rounded-md bg-atencao-50 px-3 py-2 text-sm text-atencao-800">
              ⚠ <b>{divergAdmissao} funcionário(s) com data de admissão diferente entre contracheque e sistema.</b> Clique no nome para abrir o cadastro.
            </div>
          )}
          {divergAdto > 0 && (
            <div className="nao-imprimir mb-5 rounded-md bg-atraso-50 px-3 py-2 text-sm text-atraso-800">
              ⚠ <b>{divergAdto} funcionário(s) com adto do contracheque diferente do adto efetivamente pago em 20/11 pelo sistema.</b> Confira na coluna &quot;Confronto&quot;.
            </div>
          )}
          {Math.abs(totAdtoCC - totAdtoSistema) > 1 && (
            <div className="nao-imprimir mb-5 rounded-md bg-concreto-50 px-3 py-2 text-xs text-concreto-700">
              Adto confrontado — contracheque: <b>{reais(totAdtoCC)}</b> · sistema (pago em 20/11): <b>{reais(totAdtoSistema)}</b> · diferença: <b>{reais(totAdtoCC - totAdtoSistema)}</b>
            </div>
          )}

          <div className="mb-3 flex justify-end nao-imprimir">
            <BaixarCSV nome={`contracheques-${mes}`} cabecalho={csvCab} linhas={csv} />
          </div>

          <div className="overflow-x-auto rounded-lg border border-concreto-200 bg-superficie">
            <table className="tabela whitespace-nowrap text-sm">
              <thead>
                <tr>
                  <th className="text-right">Cód</th>
                  <th>Funcionário</th>
                  <th>Admissão</th>
                  <th className="text-right">HN (h/R$)</th>
                  <th className="text-right">HNot (h/R$)</th>
                  <th className="text-right">Ad.Not</th>
                  <th className="text-right">HE 70%</th>
                  <th className="text-right">Sal.Fam.</th>
                  <th className="text-right">Atestado</th>
                  <th className="text-right">Outros</th>
                  <th className="text-right">Venc.</th>
                  <th className="text-right">INSS</th>
                  <th className="text-right">Adto</th>
                  <th className="text-right">Saldo 05/12</th>
                  <th className="text-right">Confronto adto</th>
                </tr>
              </thead>
              <tbody>
                {linhas.map((l) => (
                  <tr key={l.id} className={l.rescisao ? 'bg-atencao-50/40' : ''}>
                    <td className="text-right font-mono text-xs text-concreto-500">{l.codigo_contab ?? '—'}</td>
                    <td>
                      <Link href={`/cadastros/funcionarios/${l.funcionario_id}`} className="font-semibold text-sinal-700 hover:underline">{l.funcionario_nome}</Link>
                      <div className="text-xs text-concreto-500">
                        {l.cpf ? <span className="font-mono">{l.cpf}</span> : <span className="text-atraso-700">sem CPF</span>}
                        {l.rescisao && <Selo cor="bg-atencao-100 text-atencao-800">RESCISÃO</Selo>}
                      </div>
                    </td>
                    <td className="text-xs">
                      <div>{dataBr(l.admissao_contracheque)}</div>
                      {l.divergencia_admissao && (
                        <div className="text-atencao-700" title="Sistema registra outra data">
                          sistema: {dataBr(l.admissao_sistema)}
                        </div>
                      )}
                    </td>
                    <td className="text-right font-mono">
                      {l.horas_normais_v ? <>{reais(l.horas_normais_v)}<div className="text-xs text-concreto-500">{horas(l.horas_normais_h)}</div></> : '—'}
                    </td>
                    <td className="text-right font-mono">
                      {l.horas_noturnas_v ? <>{reais(l.horas_noturnas_v)}<div className="text-xs text-concreto-500">{horas(l.horas_noturnas_h)}</div></> : '—'}
                    </td>
                    <td className="text-right font-mono">
                      {l.adicional_noturno_v ? <>{reais(l.adicional_noturno_v)}<div className="text-xs text-concreto-500">refl. {reais(l.reflexo_adic_noturno_v)}</div></> : '—'}
                    </td>
                    <td className="text-right font-mono">
                      {l.horas_extras_v ? <>{reais(l.horas_extras_v)}<div className="text-xs text-concreto-500">{horas(l.horas_extras_h)} · DSR {reais(l.reflexo_extras_v)}</div></> : '—'}
                    </td>
                    <td className="text-right font-mono">{l.salario_familia_v ? reais(l.salario_familia_v) : '—'}</td>
                    <td className="text-right font-mono">
                      {l.atestado_v ? <>{reais(l.atestado_v)}<div className="text-xs text-concreto-500">{horas(l.atestado_h)}</div></> : '—'}
                    </td>
                    <td className="text-right font-mono">{l.outros_vencimentos_v ? <>{reais(l.outros_vencimentos_v)}<div className="text-xs text-concreto-500" title={l.observacoes ?? ''}>aditivo</div></> : '—'}</td>
                    <td className="text-right font-mono font-semibold">{reais(l.total_vencimentos_v)}</td>
                    <td className="text-right font-mono text-atraso-700">
                      {reais(l.inss_v)}
                      <div className="text-xs text-concreto-500">{l.inss_pct}%</div>
                    </td>
                    <td className="text-right font-mono text-atraso-700">{l.adiantamento_v ? `−${reais(l.adiantamento_v)}` : '—'}</td>
                    <td className="text-right font-mono font-bold text-ok-700">{reais(l.liquido_v)}</td>
                    <td className="text-right text-xs">
                      {l.adiantamento_v > 0 && l.adto_pago_v > 0 ? (
                        Math.abs(Number(l.adiantamento_v) - Number(l.adto_pago_v)) < 0.5
                          ? <span className="text-ok-700">✓ bate</span>
                          : <span className="text-atraso-700 font-mono" title={`contracheque: ${reais(l.adiantamento_v)} · sistema: ${reais(l.adto_pago_v)}`}>Δ {reais(Number(l.adiantamento_v) - Number(l.adto_pago_v))}</span>
                      ) : l.adto_pago_v > 0 ? (
                        <span className="text-atencao-700 font-mono" title="Pagamos adto mas contracheque não descontou">adto pago no sistema: {reais(l.adto_pago_v)}</span>
                      ) : <span className="text-concreto-400">—</span>}
                    </td>
                  </tr>
                ))}
                <tr className="bg-concreto-50 font-semibold">
                  <td colSpan={10}>Totais</td>
                  <td className="text-right font-mono">{reais(totVenc)}</td>
                  <td className="text-right font-mono">{reais(totInss)}</td>
                  <td className="text-right font-mono">−{reais(totAdtoCC)}</td>
                  <td className="text-right font-mono text-ok-700">{reais(totLiq)}</td>
                  <td></td>
                </tr>
              </tbody>
            </table>
          </div>

          {rescisoes.length > 0 && (
            <Cartao titulo="Rescisão no contracheque" className="mt-5">
              <table className="tabela text-sm">
                <thead><tr><th>Funcionário</th><th className="text-right">Saldo salário</th><th className="text-right">13º resc.</th><th className="text-right">Férias</th><th className="text-right">1/3 férias</th><th className="text-right">Desc. rescisão</th><th className="text-right">Total</th></tr></thead>
                <tbody>
                  {rescisoes.map((l) => (
                    <tr key={l.id}>
                      <td><b>{l.funcionario_nome}</b> <span className="text-xs text-concreto-500">dem. {dataBr(l.data_demissao)}</span></td>
                      <td className="text-right font-mono">{reais(l.saldo_salario_v)}</td>
                      <td className="text-right font-mono">{reais(l.decimo_rescisao_v)}</td>
                      <td className="text-right font-mono">{reais(l.ferias_rescisao_v)}</td>
                      <td className="text-right font-mono">{reais(l.terco_ferias_rescisao_v)}</td>
                      <td className="text-right font-mono text-atraso-700">−{reais(l.descontos_rescisao_v)}</td>
                      <td className="text-right font-mono font-bold">{reais(l.liquido_v)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </Cartao>
          )}

          <p className="mt-4 text-xs text-concreto-500">
            Valores vêm dos contracheques da contabilidade (não calculados pelo sistema). O adto no contracheque é o código 981 DESC.ADIANT.SALARIAL lançado pela contabilidade. O saldo 05/12 é o líquido já com o adto descontado. A coluna &quot;Confronto adto&quot; compara o adto do contracheque com o que de fato pagamos em 20/11 pelo sistema.
          </p>
        </>
      )}
    </>
  );
}
