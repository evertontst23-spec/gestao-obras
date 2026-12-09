import { exigirPapel } from '@/lib/sessao';
import { Cabecalho, Vazio } from '@/components/ui';
import { AbasDP, mesAtual, nomeMes } from '@/components/AbasDP';
import { BaixarCSV } from '@/components/BaixarCSV';
import { BotaoImprimir } from '@/components/BotaoImprimir';
import { Botao, FormAcao } from '@/components/formulario';
import { reais } from '@/lib/dominio';
import { num } from '@/lib/formato';
import { fecharFolha } from '../acoes';
import { soma, type LinhaFolha } from '../tipos';
import Link from 'next/link';

export const metadata = { title: 'Folha' };

type Grupo = 'clt_cad' | 'clt_parceira' | 'pj' | 'contrato' | 'terceiro';
const GRUPOS: Record<Grupo, string> = {
  clt_cad: 'CLT CAD',
  clt_parceira: 'CLT parceiras (IDERES, FÊNIX, A2, Mundial)',
  pj: 'PJ — prestadores',
  contrato: 'Contrato — acordos mensais',
  terceiro: 'Terceirizados',
};

function classificar(l: LinhaFolha): Grupo {
  const v = (l.vinculo ?? '').toLowerCase();
  if (v === 'pj') return 'pj';
  if (v === 'contrato') return 'contrato';
  const emp = (l.empregador ?? '').toUpperCase();
  if (emp === 'CAD') return 'clt_cad';
  if (emp && (l.fechamento_externo || ['IDERES', 'FÊNIX', 'FENIX', 'A2', 'A2 ENGENHARIA', 'MUNDIAL'].some((p) => emp.includes(p)))) return 'clt_parceira';
  if (emp) return 'clt_parceira';
  return 'terceiro';
}

export default async function Folha({ searchParams }: { searchParams: Promise<{ mes?: string }> }) {
  const sp = await searchParams;
  const { supabase, perfil } = await exigirPapel('admin', 'rh', 'financeiro');

  const { data: comps } = await supabase.from('folhas').select('competencia').order('competencia', { ascending: false }).limit(24);
  const compsUnicas = [...new Set((comps ?? []).map((c) => c.competencia.slice(0, 7)))];
  const mes = sp.mes && /^\d{4}-\d{2}$/.test(sp.mes) ? sp.mes : (compsUnicas[0] ?? mesAtual());
  if (!compsUnicas.includes(mes)) compsUnicas.unshift(mes);

  const { data: fechadas } = await supabase.from('folhas').select('*, perfis:fechada_por(nome)').eq('competencia', `${mes}-01`);
  const geral = (fechadas ?? []).find((x) => !x.obra_id);
  let linhas: LinhaFolha[];
  let erro: string | null = null;
  if (geral) {
    linhas = geral.itens as LinhaFolha[];
  } else {
    const r = await supabase.rpc('folha_previa', { p_mes: `${mes}-01`, p_obra: null });
    linhas = (r.data ?? []) as LinhaFolha[];
    erro = r.error?.message ?? null;
  }
  const { data: saidos } = await supabase.from('funcionarios').select('id').eq('ativo', false);
  const saiu = new Set((saidos ?? []).map((x) => x.id));
  linhas = linhas.filter((l) => !saiu.has(l.funcionario_id));

  // agrupa por vinculo
  const grupos = new Map<Grupo, LinhaFolha[]>();
  (Object.keys(GRUPOS) as Grupo[]).forEach((g) => grupos.set(g, []));
  linhas.forEach((l) => { const g = classificar(l); grupos.get(g)!.push(l); });
  grupos.forEach((ls) => ls.sort((a, b) => a.nome.localeCompare(b.nome)));

  const he = (l: LinhaFolha) => Number(l.he_util_valor) + Number(l.he_100_valor) + Number(l.dsr_he);
  const heH = (l: LinhaFolha) => Number(l.he_util_h) + Number(l.he_100_h);
  const desc = (l: LinhaFolha) => Number(l.desconto_faltas) + Number(l.desconto_atrasos) + Number(l.inss) + Number(l.desconto_vt);
  const somaHE = (ls: LinhaFolha[]) => ls.reduce((s, l) => s + he(l), 0);
  const somaDesc = (ls: LinhaFolha[]) => ls.reduce((s, l) => s + desc(l), 0);

  const cab = ['Vínculo', 'Funcionário', 'Função', 'Obra', 'Empregador', 'Salário base', 'HE (h)', 'HE (R$)', 'Faltas (dias)', 'Faltas (R$)', 'INSS', 'VT', 'Total descontos', 'Valor a pagar'];
  const csv = (Object.keys(GRUPOS) as Grupo[]).flatMap((g) =>
    (grupos.get(g) ?? []).map((l) => [GRUPOS[g], l.nome, l.funcao ?? '', l.obra_codigo ?? '', l.empregador ?? '', l.salario_base, num(heH(l)), he(l).toFixed(2), l.faltas, Number(l.desconto_faltas).toFixed(2), Number(l.inss).toFixed(2), Number(l.desconto_vt).toFixed(2), desc(l).toFixed(2), Number(l.liquido_estimado).toFixed(2)]),
  );

  const rh = ['admin', 'rh'].includes(perfil.papel);
  const podeFechar = !geral && rh;

  return (
    <>
      <Cabecalho titulo="Folha" sub={`Salário, horas extras, faltas e descontos de cada funcionário — separado por vínculo. Competência: ${nomeMes(mes)}.`}
        acoes={<div className="flex gap-2"><BaixarCSV nome={`folha-${mes}`} cabecalho={cab} linhas={csv} /><BotaoImprimir rotulo="Imprimir / PDF" /></div>} />
      <AbasDP atual="folha" mes={mes} />

      <div className="nao-imprimir mb-5 flex flex-wrap items-center gap-2 text-sm">
        <span className="font-semibold text-concreto-600">Mês:</span>
        {compsUnicas.map((c) => (
          <Link key={c} href={`/dp/folha?mes=${c}`} className={`rounded-md border px-3 py-1.5 text-sm font-semibold capitalize ${c === mes ? 'border-sinal-500 bg-sinal-500 text-white' : 'border-concreto-300 bg-superficie text-concreto-700 hover:border-sinal-400'}`}>{nomeMes(c)}</Link>
        ))}
        <form className="flex items-center gap-1"><input type="month" name="mes" defaultValue={mes} className="entrada w-auto py-1.5" /><button className="rounded-md border border-concreto-300 bg-superficie px-2 py-1.5 font-semibold">ir</button></form>
        {geral && <span className="ml-2 rounded-md bg-ok-50 px-2 py-1 text-xs font-semibold text-ok-700">Folha fechada</span>}
      </div>

      {erro && <p className="mb-4 rounded-md bg-atraso-50 px-3 py-2 text-sm text-atraso-700">{erro}</p>}

      {!linhas.length ? <Vazio>Nenhum funcionário ativo em {nomeMes(mes)}.</Vazio> : (
        <div className="space-y-5">
          {(Object.keys(GRUPOS) as Grupo[]).map((g) => {
            const ls = grupos.get(g) ?? [];
            if (!ls.length) return null;
            const totHE = somaHE(ls);
            const totDesc = somaDesc(ls);
            const totLiq = ls.reduce((s, l) => s + Number(l.liquido_estimado), 0);
            return (
              <section key={g} className="rounded-lg border border-concreto-200 bg-superficie">
                <header className="flex flex-wrap items-baseline justify-between gap-3 border-b border-concreto-200 px-4 py-3">
                  <h2 className="text-base font-bold text-concreto-800">{GRUPOS[g]} <span className="ml-1 text-sm font-normal text-concreto-500">· {ls.length} pessoa(s)</span></h2>
                  <div className="text-sm text-concreto-600">
                    <span>HE: <b className="font-mono">{reais(totHE)}</b></span>
                    <span className="ml-4">Descontos: <b className="font-mono">{reais(totDesc)}</b></span>
                    <span className="ml-4">Valor a pagar: <b className="font-mono text-ok-700">{reais(totLiq)}</b></span>
                  </div>
                </header>
                <div className="overflow-x-auto">
                  <table className="tabela whitespace-nowrap text-sm">
                    <thead><tr>
                      <th>Funcionário</th>
                      <th>Função / obra</th>
                      <th className="text-right">Salário base</th>
                      <th className="text-right">Horas extras</th>
                      <th className="text-right">Faltas</th>
                      <th className="text-right">Descontos</th>
                      <th className="text-right">Valor a pagar</th>
                    </tr></thead>
                    <tbody>
                      {ls.map((l) => (
                        <tr key={l.funcionario_id}>
                          <td>
                            <Link className="link" href={`/dp/espelho?mes=${mes}&func=${l.funcionario_id}`}>{l.nome}</Link>
                            {l.empregador && g !== 'clt_cad' && <div className="text-xs text-concreto-500">{l.empregador}</div>}
                          </td>
                          <td className="text-xs text-concreto-600">{l.funcao ?? '—'}{l.obra_codigo && ` · ${l.obra_codigo}`}</td>
                          <td className="text-right font-mono">{reais(Number(l.salario_base) + Number(l.insalubridade) + Number(l.periculosidade))}</td>
                          <td className="text-right font-mono">
                            {he(l) > 0 ? reais(he(l)) : '—'}
                            {heH(l) > 0 && <div className="text-xs text-concreto-500">{num(heH(l))} h</div>}
                          </td>
                          <td className="text-right font-mono">
                            {Number(l.desconto_faltas) > 0 ? <span className="text-atraso-700">−{reais(l.desconto_faltas)}</span> : '—'}
                            {l.faltas > 0 && <div className="text-xs text-concreto-500">{l.faltas} dia(s)</div>}
                          </td>
                          <td className="text-right font-mono">
                            {desc(l) > 0 ? <span className="text-atraso-700">−{reais(desc(l))}</span> : '—'}
                            {Number(l.inss) > 0 && <div className="text-xs text-concreto-500">INSS {reais(l.inss)}</div>}
                          </td>
                          <td className="text-right font-mono font-bold text-ok-700">{reais(l.liquido_estimado)}</td>
                        </tr>
                      ))}
                    </tbody>
                    <tfoot>
                      <tr className="bg-concreto-50 font-semibold">
                        <td colSpan={3}>Totais ({ls.length})</td>
                        <td className="text-right font-mono">{reais(totHE)}</td>
                        <td className="text-right font-mono text-atraso-700">−{reais(ls.reduce((s, l) => s + Number(l.desconto_faltas), 0))}</td>
                        <td className="text-right font-mono text-atraso-700">−{reais(totDesc)}</td>
                        <td className="text-right font-mono text-ok-700">{reais(totLiq)}</td>
                      </tr>
                    </tfoot>
                  </table>
                </div>
              </section>
            );
          })}

          <section className="rounded-lg border-2 border-ok-500 bg-ok-50 px-4 py-3">
            <div className="flex flex-wrap items-baseline justify-between gap-3">
              <h2 className="text-base font-bold text-ok-900">Total geral da folha de {nomeMes(mes)}</h2>
              <div className="text-sm text-ok-900">
                <span>{linhas.length} pessoa(s) · Bruto: <b className="font-mono">{reais(soma(linhas, 'bruto'))}</b></span>
                <span className="ml-4">Descontos: <b className="font-mono">−{reais(linhas.reduce((s, l) => s + desc(l), 0))}</b></span>
                <span className="ml-4 text-lg">Valor a pagar: <b className="font-mono">{reais(soma(linhas, 'liquido_estimado'))}</b></span>
              </div>
            </div>
          </section>

          {podeFechar && (
            <section className="nao-imprimir rounded-lg border border-concreto-200 bg-superficie px-4 py-3">
              <p className="mb-2 text-sm text-concreto-600">Ao fechar, os valores desta competência são gravados e não mudam mais, mesmo que o ponto seja corrigido depois.</p>
              <FormAcao acao={fecharFolha}><input type="hidden" name="mes" value={mes} /><Botao variante="escuro">Fechar folha de {nomeMes(mes)}</Botao></FormAcao>
            </section>
          )}

          <p className="text-xs text-concreto-500">
            Benefícios fora do bruto: VA {reais(soma(linhas, 'vale_alimentacao'))} · VT {reais(soma(linhas, 'vale_transporte'))}.<br/>
            Pagamentos (adiantamento, saldo, retroativos) e exportação do C6 Bank: <Link href={`/dp/pagamentos`} className="link">Pagamentos</Link> · <Link href={`/dp/fechamento?mes=${mes}`} className="link">Fechamento mensal</Link>.
          </p>
        </div>
      )}
    </>
  );
}
