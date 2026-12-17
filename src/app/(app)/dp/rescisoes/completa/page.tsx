import Link from 'next/link';
import { exigirPapel } from '@/lib/sessao';
import { Cabecalho, Cartao, Selo, Vazio } from '@/components/ui';
import { AbasDP } from '@/components/AbasDP';
import { reais } from '@/lib/dominio';
import { BotaoImprimir } from '@/components/BotaoImprimir';
import { calcularRescisoes, type Rescisao } from '@/lib/rescisoes';

export const metadata = { title: 'Rescisões completas' };

const MOTIVO: Record<string, string> = {
  experiencia_termino: 'Fim normal do contrato de experiência',
  experiencia_antecipada_empregador: 'Saída antes do fim do contrato de experiência (por decisão da empresa)',
};
const dataBr = (s: string | null) => (s ? s.split('-').reverse().join('/') : '—');

function Extrato({ r }: { r: Rescisao }) {
  const recebe = r.itens.filter((i) => i.tipo === 'provento');
  const desconta = r.itens.filter((i) => i.tipo === 'desconto');
  return (
    <details className="group mb-3 rounded-lg border border-concreto-200 bg-superficie">
      <summary className="flex cursor-pointer select-none flex-wrap items-center gap-2 px-4 py-3 hover:bg-concreto-50">
        <span className="text-concreto-500 transition-transform group-open:rotate-90">▸</span>
        <span className="font-semibold">{r.nome}</span>
        <span className="text-sm text-concreto-500">{r.funcao ?? ''}</span>
        <Selo cor={r.status === 'simulacao' ? 'bg-concreto-100 text-concreto-700' : r.status === 'pago' ? 'bg-sinal-50 text-sinal-700' : 'bg-atencao-50 text-atencao-800'}>
          {r.status === 'simulacao' ? 'Simulação' : r.status === 'pago' ? 'Pago' : 'A pagar'}</Selo>
        <span className="text-xs text-concreto-600">admissão <b>{dataBr(r.admissao)}</b> · saída <b>{dataBr(r.desligamento)}</b></span>
        <span className="ml-auto font-mono text-lg font-bold text-sinal-700">{reais(r.liquido)}</span>
        <span className="text-xs text-concreto-500 group-open:hidden">ver detalhes</span>
      </summary>
      <div className="border-t border-concreto-200 p-4">
      <p className="mb-1 text-sm"><Link href={`/cadastros/funcionarios/${r.funcionarioId}`} className="text-sinal-700 hover:underline">Abrir cadastro</Link></p>
      <p className="mb-4 text-sm text-concreto-700">
        Admitido em <b>{dataBr(r.admissao)}</b> · último dia <b>{dataBr(r.desligamento)}</b> · contrato até <b>{dataBr(r.fimContrato)}</b> · salário <b>{reais(r.salario)}</b><br />
        <b>Motivo:</b> {MOTIVO[r.tipo] ?? r.tipo}
      </p>

      <div className="grid gap-4 lg:grid-cols-2">
        <div className="rounded-lg border border-sinal-200 p-3">
          <div className="mb-2 text-sm font-bold text-sinal-700">➕ O que ele recebe</div>
          {recebe.map((i) => (
            <div key={i.rotulo} className="border-b border-concreto-100 py-2 last:border-0">
              <div className="flex justify-between gap-3 text-sm font-semibold"><span>{i.rotulo}</span><span className="font-mono">{i.valor === 0 ? '—' : reais(i.valor)}</span></div>
              {i.explica && <div className="text-xs text-concreto-500">{i.explica}</div>}
            </div>
          ))}
          <div className="mt-2 flex justify-between border-t-2 border-sinal-200 pt-2 text-sm font-bold"><span>Total que recebe</span><span className="font-mono">{reais(r.proventos)}</span></div>
        </div>

        <div className="rounded-lg border border-atraso-200 p-3">
          <div className="mb-2 text-sm font-bold text-atraso-700">➖ O que é descontado</div>
          {desconta.length ? desconta.map((i) => (
            <div key={i.rotulo} className="border-b border-concreto-100 py-2 last:border-0">
              <div className="flex justify-between gap-3 text-sm font-semibold"><span>{i.rotulo}</span><span className="font-mono text-atraso-700">− {reais(i.valor)}</span></div>
              {i.explica && <div className="text-xs text-concreto-500">{i.explica}</div>}
            </div>
          )) : <div className="py-2 text-sm text-concreto-500">Nada a descontar.</div>}
          <div className="mt-2 flex justify-between border-t-2 border-atraso-200 pt-2 text-sm font-bold"><span>Total descontado</span><span className="font-mono text-atraso-700">− {reais(r.descontos)}</span></div>
        </div>
      </div>

      <div className="mt-4 rounded-lg bg-sinal-50 p-4">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <div className="text-xs font-semibold uppercase tracking-wide text-sinal-800">Valor final da rescisão completa</div>
            <div className="font-mono text-sm text-concreto-700">{reais(r.proventos)} que recebe − {reais(r.descontos)} de descontos = {reais(r.liquidoCalculado)}</div>
            {Math.abs(r.liquido - r.liquidoCalculado) >= 0.01 && <div className="text-xs font-semibold text-sinal-800">{r.trct != null ? 'Valor oficial da contabilidade' : 'Ajuste'} com adiantamento e 13º somados: {reais(r.liquido)} ({r.liquido > r.liquidoCalculado ? '+' : '−'} {reais(Math.abs(r.liquido - r.liquidoCalculado))} em relação à conta acima: horas extras de dezembro, médias e arredondamentos que a contabilidade inclui)</div>}
          </div>
          <div className="font-mono text-3xl font-bold text-sinal-700">{reais(r.liquido)}</div>
        </div>
        <div className="mt-2 text-xs text-concreto-600">Pix: <span className="font-mono">{r.pix ?? 'sem chave cadastrada'}</span></div>
      </div>

      <p className="mt-3 text-xs text-concreto-500">
        <b>FGTS (a CAD paga por guia, não vai no Pix):</b>{' '}
        {r.fgts.multa40 > 0
          ? <>FGTS do mês {reais(r.fgts.mes)} + multa de 40% de <b>{reais(r.fgts.multa40)}</b>, porque a saída é antes do fim do contrato. </>
          : <>FGTS do mês {reais(r.fgts.mes)}; não tem multa de 40%, porque o contrato terminou no prazo normal. </>}
        {r.multaPorFora > 0 && <>Como a contabilidade lançou término normal, não há multa de 40% do FGTS na guia. </>}
        Custo total da CAD com ele: <b>{reais(r.liquido + r.fgts.mes + r.fgts.multa40)}</b>.
      </p>
      </div>
    </details>
  );
}


/** Rescisão completa: adiantamento de dezembro e 2ª parcela do 13º dentro da rescisão, sem abater nada. */
export default async function RescisoesCompletas() {
  const { supabase } = await exigirPapel('admin', 'rh', 'financeiro');
  const lista = (await calcularRescisoes(supabase, { completa: true })).filter((r) => r.status !== 'simulacao');
  const soma = (k: (r: Rescisao) => number) => lista.reduce((s, r) => s + k(r), 0);

  return (
    <>
      <Cabecalho titulo="Rescisões completas"
        sub="Cada rescisão com todas as verbas dentro: saldo de salário, 13º (2ª parcela), férias + 1/3, multa do art. 479 quando houver — sem abater o adiantamento de 18/12 nem a 2ª parcela do 13º. Serve para conferir a conta cheia; o que de fato será pago está na aba Rescisões."
        acoes={<BotaoImprimir rotulo="Imprimir / PDF" />} />
      <AbasDP atual="resc-comp" />

      {!lista.length ? <Vazio>Nenhuma rescisão lançada.</Vazio> : (<>
        <Cartao titulo="Resumo" className="mb-5">
          <div className="overflow-x-auto">
            <table className="tabela text-sm">
              <thead><tr><th>Funcionário</th><th>Admissão</th><th>Saída</th><th>Motivo</th><th className="text-right">Rescisão completa</th><th className="text-right">FGTS mês + multa 40%</th><th className="text-right">Custo total CAD</th></tr></thead>
              <tbody>
                {lista.map((r) => (
                  <tr key={r.id}>
                    <td className="font-semibold">{r.nome}</td><td>{dataBr(r.admissao)}</td><td>{dataBr(r.desligamento)}</td>
                    <td className="text-xs">{r.fgts.multa40 > 0 ? 'Antes do fim (com multa)' : 'Fim normal (sem multa)'}</td>
                    <td className="text-right font-mono font-bold text-sinal-700">{reais(r.liquido)}</td>
                    <td className="text-right font-mono">{reais(r.fgts.mes + r.fgts.multa40)}</td>
                    <td className="text-right font-mono font-semibold">{reais(r.liquido + r.fgts.mes + r.fgts.multa40)}</td>
                  </tr>
                ))}
                <tr className="bg-concreto-50 font-bold"><td colSpan={4}>Total ({lista.length})</td>
                  <td className="text-right font-mono text-sinal-700">{reais(soma((r) => r.liquido))}</td>
                  <td className="text-right font-mono">{reais(soma((r) => r.fgts.mes + r.fgts.multa40))}</td>
                  <td className="text-right font-mono">{reais(soma((r) => r.liquido + r.fgts.mes + r.fgts.multa40))}</td></tr>
              </tbody>
            </table>
          </div>
          <p className="mt-2 text-xs text-concreto-500">Diferença para a aba Rescisões: {reais(soma((r) => r.adiantamentoPago + r.decimo2aPago))} (adiantamento {reais(soma((r) => r.adiantamentoPago))} + 2ª parcela do 13º {reais(soma((r) => r.decimo2aPago))}), que aqui estão dentro da rescisão. A 1ª parcela do 13º (20/11) continua descontada.</p>
        </Cartao>
        <p className="mb-2 text-xs text-concreto-500">Clique no nome para ver a conta completa.</p>
        {lista.map((r) => <Extrato key={r.id} r={r} />)}
      </>)}
    </>
  );
}
