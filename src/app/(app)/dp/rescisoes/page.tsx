import Link from 'next/link';
import { exigirPapel } from '@/lib/sessao';
import { Cabecalho, Cartao, Selo, Vazio } from '@/components/ui';
import { AbasDP } from '@/components/AbasDP';
import { reais } from '@/lib/dominio';
import { BotaoImprimir } from '@/components/BotaoImprimir';
import { calcularRescisoes } from '@/lib/rescisoes';

export const metadata = { title: 'Rescisões' };

const TIPOS: Record<string, string> = {
  experiencia_termino: 'Término normal do contrato de experiência (sem multa art. 479 e sem multa de 40% do FGTS)',
  experiencia_antecipada_empregador: 'Término antecipado do contrato de experiência pela empresa (art. 479 CLT)',
};
const dataBr = (s: string | null) => (s ? s.split('-').reverse().join('/') : '—');

export default async function Rescisoes() {
  const { supabase } = await exigirPapel('admin', 'rh', 'financeiro');
  const lista = await calcularRescisoes(supabase);
  const aPagar = lista.filter((r) => r.status === 'a_pagar');
  const simul = lista.filter((r) => r.status === 'simulacao');
  const total = aPagar.reduce((s, r) => s + r.liquido, 0);
  const fgts = aPagar.reduce((s, r) => s + r.fgts.multa40, 0);

  return (
    <>
      <Cabecalho titulo="Rescisões"
        sub="Cálculo de conferência das verbas rescisórias. O valor oficial é o do TRCT da contabilidade — use esta tela para conferir e para pagar."
        acoes={<BotaoImprimir rotulo="Imprimir / PDF" />} />
      <AbasDP atual="resc" />

      {!lista.length ? <Vazio>Nenhuma rescisão lançada.</Vazio> : (<>
        <Cartao titulo="Total a pagar aos funcionários" className="mb-5 border-2 border-sinal-500">
          <div className="flex flex-wrap items-end justify-between gap-6">
            <div>
              <div className="font-mono text-4xl font-bold text-sinal-700">{reais(total)}</div>
              <div className="text-xs text-concreto-500">{aPagar.length} rescisão(ões) a pagar · + multa de 40% do FGTS a recolher {reais(fgts)} (guia, não vai no Pix)</div>
              {simul.length > 0 && <div className="mt-1 text-xs text-atencao-800">Simulações (fora do total): {simul.length} · líquido {reais(simul.reduce((s, r) => s + r.liquido, 0))} + multa FGTS {reais(simul.reduce((s, r) => s + r.fgts.multa40, 0))}</div>}
            </div>
            <form className="nao-imprimir flex flex-wrap items-end gap-2" action="/dp/rescisoes/c6" method="get">
              <label><span className="mb-1 block text-xs font-semibold text-concreto-700">Data do pagamento</span>
                <input type="date" name="data" defaultValue="2026-12-18" className="entrada w-auto" /></label>
              <button className="h-[42px] rounded-md bg-teal-700 px-4 py-2 text-sm font-semibold text-white">⬇ Baixar planilha C6 ({aPagar.filter((r) => r.pix).length} Pix)</button>
            </form>
          </div>
        </Cartao>

        {[['A pagar', aPagar], ['Simulação (não é pagamento)', simul]].filter(([, ls]) => (ls as typeof lista).length).map(([titulo, ls]) => {
          const l = ls as typeof lista;
          const soma = (k: (r: (typeof lista)[number]) => number) => l.reduce((s, r) => s + k(r), 0);
          return (
            <Cartao key={titulo as string} titulo={`Resumo — ${titulo}`} className="mb-5">
              <div className="overflow-x-auto">
                <table className="tabela whitespace-nowrap text-sm">
                  <thead><tr>
                    <th>Funcionário</th><th>Último dia</th><th className="text-right">Proventos</th><th className="text-right">Descontos</th>
                    <th className="text-right">Valor final (Pix ao funcionário)</th><th className="text-right">Multa 40% FGTS (guia)</th><th className="text-right">Custo total CAD</th>
                  </tr></thead>
                  <tbody>
                    {l.map((r) => (
                      <tr key={r.id}>
                        <td className="font-semibold">{r.nome}<div className="text-xs font-normal text-concreto-500">{r.funcao ?? '—'}</div></td>
                        <td>{dataBr(r.desligamento)}</td>
                        <td className="text-right font-mono">{reais(r.proventos)}</td>
                        <td className="text-right font-mono text-atraso-700">− {reais(r.descontos)}</td>
                        <td className="text-right font-mono text-base font-bold text-sinal-700">{reais(r.liquido)}</td>
                        <td className="text-right font-mono">{reais(r.fgts.multa40)}</td>
                        <td className="text-right font-mono">{reais(r.liquido + r.fgts.multa40)}</td>
                      </tr>
                    ))}
                    <tr className="bg-concreto-50 font-bold">
                      <td colSpan={2}>Total</td>
                      <td className="text-right font-mono">{reais(soma((r) => r.proventos))}</td>
                      <td className="text-right font-mono text-atraso-700">− {reais(soma((r) => r.descontos))}</td>
                      <td className="text-right font-mono text-base text-sinal-700">{reais(soma((r) => r.liquido))}</td>
                      <td className="text-right font-mono">{reais(soma((r) => r.fgts.multa40))}</td>
                      <td className="text-right font-mono">{reais(soma((r) => r.liquido + r.fgts.multa40))}</td>
                    </tr>
                  </tbody>
                </table>
              </div>
            </Cartao>
          );
        })}

        <h2 className="mb-3 mt-6 text-sm font-semibold uppercase tracking-wide text-concreto-600">Detalhe de cada rescisão</h2>
        {lista.map((r) => (
          <Cartao key={r.id} className="mb-4"
            titulo={<span className="flex flex-wrap items-center gap-2"><Link href={`/cadastros/funcionarios/${r.funcionarioId}`} className="hover:underline">{r.nome}</Link>
              <Selo cor={r.status === 'pago' ? 'bg-sinal-50 text-sinal-700' : r.status === 'simulacao' ? 'bg-concreto-100 text-concreto-700' : 'bg-atencao-50 text-atencao-800'}>{r.status === 'pago' ? 'Pago' : r.status === 'simulacao' ? 'Simulação' : 'A pagar'}</Selo></span>}>
            <div className="mb-3 grid gap-x-6 gap-y-1 text-sm text-concreto-700 sm:grid-cols-2 lg:grid-cols-3">
              <div><b>Função:</b> {r.funcao ?? '—'}</div>
              <div><b>Salário:</b> {reais(r.salario)}</div>
              <div><b>CPF:</b> {r.cpf ?? '—'}</div>
              <div><b>Admissão:</b> {dataBr(r.admissao)}</div>
              <div><b>Último dia:</b> {dataBr(r.desligamento)}</div>
              <div><b>Fim do contrato:</b> {dataBr(r.fimContrato)}</div>
              <div className="sm:col-span-2 lg:col-span-3"><b>Motivo:</b> {TIPOS[r.tipo] ?? r.tipo}</div>
              <div className="sm:col-span-2 lg:col-span-3"><b>Pix:</b> <span className="font-mono">{r.pix ?? 'sem chave'}</span></div>
            </div>
            {r.observacao && <p className="mb-3 rounded-md bg-concreto-50 px-3 py-2 text-xs text-concreto-700">{r.observacao}</p>}
            <div className="overflow-x-auto">
              <table className="tabela text-sm">
                <thead><tr><th>Verba</th><th>Referência</th><th className="text-right">Proventos</th><th className="text-right">Descontos</th></tr></thead>
                <tbody>
                  {r.itens.map((i) => (
                    <tr key={i.rotulo}>
                      <td>{i.rotulo}</td><td className="text-xs text-concreto-500">{i.ref}</td>
                      <td className="text-right font-mono">{i.tipo === 'provento' ? (i.valor === 0 ? 'quitado' : reais(i.valor)) : ''}</td>
                      <td className="text-right font-mono text-atraso-700">{i.tipo === 'desconto' ? reais(i.valor) : ''}</td>
                    </tr>
                  ))}
                  <tr className="bg-concreto-50 font-semibold">
                    <td colSpan={2}>Totais</td><td className="text-right font-mono">{reais(r.proventos)}</td><td className="text-right font-mono text-atraso-700">{reais(r.descontos)}</td>
                  </tr>
                  <tr className="font-bold">
                    <td colSpan={2}>Líquido a pagar</td><td colSpan={2} className="text-right font-mono text-lg text-sinal-700">{reais(r.liquido)}</td>
                  </tr>
                </tbody>
              </table>
            </div>
            <p className="mt-3 text-xs text-concreto-500">
              FGTS (recolhido pela empresa): depósitos {reais(r.fgts.depositos)} (8% de {reais(r.fgts.baseMesesAnteriores)} dos meses anteriores + {reais(r.fgts.baseRescisao)} da rescisão) · {r.fgts.multa40 > 0 ? <b>multa de 40% a recolher: {reais(r.fgts.multa40)}</b> : <b>sem multa de 40% (término normal do contrato)</b>}.
              Não há aviso prévio (contrato a prazo). {r.observacao?.startsWith('SIMULAÇÃO') ? 'Multa do art. 479 = metade dos dias que faltavam para o fim do contrato.' : 'Quinzena de dezembro e 2ª parcela do 13º não foram pagas e já estão incluídas no saldo e no 13º acima.'}
            </p>
          </Cartao>
        ))}
      </>)}
    </>
  );
}
