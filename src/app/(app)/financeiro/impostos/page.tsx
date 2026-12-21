import Link from 'next/link';
import { exigirPapel } from '@/lib/sessao';
import { Cabecalho, Cartao, Indicador, Selo, Vazio } from '@/components/ui';
import { AbasFinanceiro } from '@/components/AbasFinanceiro';
import { FormAcao, Botao } from '@/components/formulario';
import { reais } from '@/lib/dominio';
import { hojeISO } from '@/lib/formato';
import { registrarImposto, marcarImpostoPago, reabrirImposto, cancelarImposto } from './acoes';

export const metadata = { title: 'Impostos' };

const TIPO: Record<string, string> = {
  das_simples: 'DAS — Simples Nacional',
  darf_irpj: 'DARF — IRPJ',
  darf_csll: 'DARF — CSLL',
  darf_pis: 'DARF — PIS',
  darf_cofins: 'DARF — COFINS',
  darf_irrf: 'DARF — IRRF (retido na fonte)',
  darf_inss_cp: 'DARF — INSS / Contribuição Previdenciária',
  fgts_mensal: 'FGTS Digital — mensal (DAE)',
  fgts_rescisorio: 'FGTS — rescisório',
  icms: 'ICMS',
  iss: 'ISS',
  honorarios_contab: 'Honorários da contabilidade',
  outro: 'Outro imposto / taxa',
};
const dataBr = (d: string | null) => (d ? d.split('-').reverse().join('/') : '—');
const mesBr = (d: string) => { const [a, m] = d.split('-'); return `${['jan','fev','mar','abr','mai','jun','jul','ago','set','out','nov','dez'][Number(m)-1]}/${a}`; };

type Imp = { id: string; tipo: string; competencia: string; vencimento: string; valor: number; status: string; pago_em: string | null; valor_pago: number | null; numero_documento: string | null; guia_caminho: string | null; comprovante_caminho: string | null; observacoes: string | null };

export default async function Impostos({ searchParams }: { searchParams: Promise<{ mes?: string }> }) {
  const sp = await searchParams;
  const { supabase } = await exigirPapel('admin', 'financeiro');
  const { data } = await supabase.from('impostos').select('*').neq('status', 'cancelado').order('vencimento');
  const lista = (data ?? []) as Imp[];
  const hoje = hojeISO();
  const aPagar = lista.filter((i) => i.status === 'a_pagar');
  const vencidos = aPagar.filter((i) => i.vencimento < hoje);
  const prox7 = aPagar.filter((i) => i.vencimento >= hoje && i.vencimento <= hoje.replace(/-\d{2}$/, (s) => String(Number(s.slice(1)) + 7).padStart(2, '0'))) ;
  const totalAPagar = aPagar.reduce((s, i) => s + Number(i.valor), 0);
  const totalVencidos = vencidos.reduce((s, i) => s + Number(i.valor), 0);
  const mesFiltro = sp?.mes ?? hoje.slice(0, 7);
  const doMes = lista.filter((i) => i.competencia.startsWith(mesFiltro));
  const mesesDisponiveis = [...new Set(lista.map((i) => i.competencia.slice(0, 7)))].sort().reverse();
  if (!mesesDisponiveis.includes(mesFiltro)) mesesDisponiveis.unshift(mesFiltro);

  return (
    <>
      <Cabecalho titulo="Impostos" sub="DAS, DARFs, FGTS Digital, ISS e outros tributos. Lance o valor e o vencimento, anexe a guia e marque como pago quando quitar." />
      <AbasFinanceiro atual="impostos" />

      <div className="mb-5 grid grid-cols-2 gap-3 md:grid-cols-4">
        <Indicador rotulo="Total a pagar" valor={reais(totalAPagar)} detalhe={`${aPagar.length} guia(s)`} />
        <Indicador rotulo="Vencidos" valor={reais(totalVencidos)} tom={vencidos.length ? 'atraso' : 'ok'} detalhe={`${vencidos.length} guia(s)`} />
        <Indicador rotulo="Vencem nos próximos 7 dias" valor={reais(prox7.reduce((s, i) => s + Number(i.valor), 0))} tom={prox7.length ? 'atencao' : 'neutro'} detalhe={`${prox7.length} guia(s)`} />
        <Indicador rotulo="Pagos neste ano" valor={reais(lista.filter((i) => i.status === 'pago' && i.pago_em?.startsWith(hoje.slice(0, 4))).reduce((s, i) => s + Number(i.valor_pago ?? i.valor), 0))} />
      </div>

      <Cartao titulo="Lançar novo imposto" className="mb-5">
        <FormAcao acao={registrarImposto} className="grid grid-cols-1 gap-3 sm:grid-cols-6">
          <label className="block text-xs font-semibold text-concreto-700 sm:col-span-2">Tipo
            <select name="tipo" required className="entrada">
              {Object.entries(TIPO).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
            </select>
          </label>
          <label className="block text-xs font-semibold text-concreto-700">Competência (mês)<input type="month" name="competencia" required defaultValue={hoje.slice(0, 7)} className="entrada" /></label>
          <label className="block text-xs font-semibold text-concreto-700">Vencimento<input type="date" name="vencimento" required className="entrada" /></label>
          <label className="block text-xs font-semibold text-concreto-700">Valor (R$)<input name="valor" required inputMode="decimal" placeholder="0,00" className="entrada" /></label>
          <label className="block text-xs font-semibold text-concreto-700 sm:col-span-2">Nº do documento (opcional)<input name="numero_documento" className="entrada" placeholder="Nº da DARF, código de barras…" /></label>
          <label className="block text-xs font-semibold text-concreto-700 sm:col-span-4">Observações<input name="observacoes" className="entrada" placeholder="Qualquer anotação (opcional)" /></label>
          <div className="sm:col-span-6"><Botao className="h-10 px-4">Lançar imposto</Botao></div>
        </FormAcao>
      </Cartao>

      <div className="mb-3 flex flex-wrap items-center gap-2">
        <span className="text-sm font-semibold text-concreto-600">Competência:</span>
        {mesesDisponiveis.map((m) => (
          <Link key={m} href={`/financeiro/impostos?mes=${m}`} className={`rounded-md border px-2 py-1 text-xs ${m === mesFiltro ? 'border-sinal-500 bg-sinal-50 text-sinal-800 font-semibold' : 'border-concreto-200 text-concreto-600 hover:border-sinal-300'}`}>{mesBr(m + '-01')}</Link>
        ))}
      </div>

      <Cartao titulo={`Impostos de ${mesBr(mesFiltro + '-01')} (${doMes.length})`}>
        {!doMes.length ? <Vazio>Nenhum imposto lançado nesta competência.</Vazio> : (
          <div className="overflow-x-auto">
            <table className="tabela text-sm">
              <thead><tr><th>Tipo</th><th>Vencimento</th><th className="text-right">Valor</th><th>Situação</th><th className="text-right">Ações</th></tr></thead>
              <tbody>
                {doMes.map((i) => {
                  const atrasado = i.status === 'a_pagar' && i.vencimento < hoje;
                  return (
                    <tr key={i.id}>
                      <td><div className="font-semibold">{TIPO[i.tipo] ?? i.tipo}</div>{i.numero_documento && <div className="text-[11px] text-concreto-500">{i.numero_documento}</div>}{i.observacoes && <div className="text-[11px] text-concreto-500">{i.observacoes}</div>}</td>
                      <td>{dataBr(i.vencimento)}</td>
                      <td className="text-right font-mono">{reais(i.valor)}{i.status === 'pago' && i.valor_pago != null && Math.abs(Number(i.valor_pago) - Number(i.valor)) > 0.01 && <div className="text-[11px] text-concreto-500">pago {reais(Number(i.valor_pago))}</div>}</td>
                      <td>
                        {i.status === 'pago'
                          ? <Selo cor="bg-sinal-50 text-sinal-700">Pago em {dataBr(i.pago_em)}</Selo>
                          : atrasado
                            ? <Selo cor="bg-atraso-50 text-atraso-700">Vencido</Selo>
                            : <Selo cor="bg-atencao-50 text-atencao-800">A pagar</Selo>}
                      </td>
                      <td className="text-right">
                        {i.status === 'a_pagar' ? (
                          <details><summary className="cursor-pointer font-semibold text-sinal-700">Marcar como pago</summary>
                            <FormAcao acao={marcarImpostoPago} className="mt-2 flex flex-wrap items-end gap-2">
                              <input type="hidden" name="id" value={i.id} />
                              <label className="block text-xs font-semibold text-concreto-700">Pago em<input type="date" name="pago_em" required defaultValue={hoje} max={hoje} className="entrada w-auto" /></label>
                              <label className="block text-xs font-semibold text-concreto-700">Valor pago (se diferente)<input name="valor_pago" inputMode="decimal" placeholder={String(i.valor).replace('.', ',')} className="entrada w-28" /></label>
                              <Botao variante="sucesso" className="h-[42px] px-3">Confirmar</Botao>
                            </FormAcao>
                          </details>
                        ) : (
                          <FormAcao acao={reabrirImposto} className="inline">
                            <input type="hidden" name="id" value={i.id} />
                            <Botao variante="secundario" className="!px-2 !py-1 !text-xs">Reabrir</Botao>
                          </FormAcao>
                        )}
                        <FormAcao acao={cancelarImposto} className="mt-1 inline-block">
                          <input type="hidden" name="id" value={i.id} />
                          <input name="motivo" placeholder="Motivo" className="entrada !h-7 w-24 !text-[11px]" />
                          <Botao variante="perigo" className="!px-2 !py-1 !text-[11px]">Cancelar</Botao>
                        </FormAcao>
                      </td>
                    </tr>);
                })}
                <tr className="bg-concreto-50 font-bold">
                  <td colSpan={2}>Total do mês</td>
                  <td className="text-right font-mono">{reais(doMes.reduce((s, i) => s + Number(i.valor), 0))}</td>
                  <td colSpan={2}></td>
                </tr>
              </tbody>
            </table>
          </div>)}
      </Cartao>

      <p className="mt-6 text-xs text-concreto-500">Para ser lançado automaticamente do eCAC e do FGTS Digital, é preciso login do contador com certificado digital ou gov.br — por enquanto, a entrada é manual ou por upload da guia. O próximo passo é a leitura do PDF da DARF para preencher sozinho o valor e o vencimento.</p>
    </>
  );
}
