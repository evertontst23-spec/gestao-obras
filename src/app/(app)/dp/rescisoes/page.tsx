import Link from 'next/link';
import { exigirPapel } from '@/lib/sessao';
import { Cabecalho, Cartao, Selo, Vazio } from '@/components/ui';
import { AbasDP } from '@/components/AbasDP';
import { reais } from '@/lib/dominio';
import { BotaoImprimir } from '@/components/BotaoImprimir';
import { calcularRescisoes, type Rescisao } from '@/lib/rescisoes';

export const metadata = { title: 'Rescisões' };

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
            <div className="text-xs font-semibold uppercase tracking-wide text-sinal-800">Valor final {r.status === 'simulacao' ? '(se fosse desligado)' : 'a pagar por Pix'}</div>
            <div className="font-mono text-sm text-concreto-700">{reais(r.proventos)} que recebe − {reais(r.descontos)} de descontos = {reais(r.liquidoCalculado)}</div>
            {r.trct != null && <div className="text-xs font-semibold text-sinal-800">✓ Valor oficial da contabilidade: {reais(r.trct)}{Math.abs(r.trct - r.liquidoCalculado) < 0.01 ? ' — bate com a conta acima' : Math.abs(r.trct - r.liquidoCalculado) < 1 ? ` (diferença de arredondamento de ${reais(r.trct - r.liquidoCalculado)})` : ` — ${reais(r.trct - r.liquidoCalculado)} a mais que a conta acima, pelas horas extras de dezembro e médias que a contabilidade incluiu`}</div>}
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
        Custo total da CAD com ele: <b>{reais(r.liquido + r.fgts.mes + r.fgts.multa40)}</b>.
      </p>
      </div>
    </details>
  );
}

export default async function Rescisoes() {
  const { supabase } = await exigirPapel('admin', 'rh', 'financeiro');
  const lista = await calcularRescisoes(supabase);
  const aPagar = lista.filter((r) => r.status === 'a_pagar');
  const simul = lista.filter((r) => r.status === 'simulacao');
  const soma = (l: Rescisao[], k: (r: Rescisao) => number) => l.reduce((s, r) => s + k(r), 0);

  return (
    <>
      <Cabecalho titulo="Rescisões"
        sub="Conta de cada rescisão explicada verba por verba. O valor oficial é o do termo de rescisão (TRCT) da contabilidade — esta tela serve para conferir e pagar."
        acoes={<BotaoImprimir rotulo="Imprimir / PDF" />} />
      <AbasDP atual="resc" />

      {!lista.length ? <Vazio>Nenhuma rescisão lançada.</Vazio> : (<>
        <Cartao titulo="Resumo geral" className="mb-5">
          <div className="overflow-x-auto">
            <table className="tabela text-sm">
              <thead><tr><th></th><th className="text-right">Pessoas</th><th className="text-right">Valor final (Pix aos funcionários)</th><th className="text-right">FGTS 8% do mês (guia)</th><th className="text-right">Multa 40% FGTS (guia)</th><th className="text-right">Custo total da CAD</th></tr></thead>
              <tbody>
                <tr><td className="font-semibold">Rescisões a pagar</td><td className="text-right">{aPagar.length}</td>
                  <td className="text-right font-mono font-semibold">{reais(soma(aPagar, (r) => r.liquido))}</td><td className="text-right font-mono">{reais(soma(aPagar, (r) => r.fgts.mes))}</td><td className="text-right font-mono">{reais(soma(aPagar, (r) => r.fgts.multa40))}</td>
                  <td className="text-right font-mono font-semibold">{reais(soma(aPagar, (r) => r.liquido + r.fgts.mes + r.fgts.multa40))}</td></tr>
                <tr><td className="font-semibold">Simulações</td><td className="text-right">{simul.length}</td>
                  <td className="text-right font-mono font-semibold">{reais(soma(simul, (r) => r.liquido))}</td><td className="text-right font-mono">{reais(soma(simul, (r) => r.fgts.mes))}</td><td className="text-right font-mono">{reais(soma(simul, (r) => r.fgts.multa40))}</td>
                  <td className="text-right font-mono font-semibold">{reais(soma(simul, (r) => r.liquido + r.fgts.mes + r.fgts.multa40))}</td></tr>
                <tr className="bg-concreto-50 text-base font-bold"><td>Juntando tudo</td><td className="text-right">{lista.length}</td>
                  <td className="text-right font-mono text-sinal-700">{reais(soma(lista, (r) => r.liquido))}</td><td className="text-right font-mono">{reais(soma(lista, (r) => r.fgts.mes))}</td><td className="text-right font-mono">{reais(soma(lista, (r) => r.fgts.multa40))}</td>
                  <td className="text-right font-mono text-sinal-700">{reais(soma(lista, (r) => r.liquido + r.fgts.mes + r.fgts.multa40))}</td></tr>
              </tbody>
            </table>
          </div>
          <p className="mt-2 text-xs text-concreto-500">"Juntando tudo" soma as rescisões a pagar com as simulações, para saber quanto custaria se as simulações também acontecessem.</p>
        </Cartao>
        {aPagar.length > 0 && (<>
          <Cartao className="mb-5 border-2 border-sinal-500" titulo="1. Rescisões a pagar">
            <div className="flex flex-wrap items-end justify-between gap-6">
              <div>
                <div className="text-sm text-concreto-600">Total a pagar por Pix aos funcionários</div>
                <div className="font-mono text-4xl font-bold text-sinal-700">{reais(soma(aPagar, (r) => r.liquido))}</div>
                <ul className="mt-2 space-y-0.5 text-sm">
                  {aPagar.map((r) => <li key={r.id} className="flex justify-between gap-6"><span>{r.nome}</span><span className="font-mono font-semibold">{reais(r.liquido)}</span></li>)}
                </ul>
                <p className="mt-2 text-xs text-concreto-500">+ FGTS do mês {reais(soma(aPagar, (r) => r.fgts.mes))} e multa de 40% {reais(soma(aPagar, (r) => r.fgts.multa40))} por guia · custo total da CAD: <b>{reais(soma(aPagar, (r) => r.liquido + r.fgts.mes + r.fgts.multa40))}</b></p>
              </div>
              <form className="nao-imprimir flex flex-wrap items-end gap-2" action="/dp/rescisoes/c6" method="get">
                <label><span className="mb-1 block text-xs font-semibold text-concreto-700">Data do pagamento</span>
                  <input type="date" name="data" defaultValue="2026-12-18" className="entrada w-auto" /></label>
                <button className="h-[42px] rounded-md bg-teal-700 px-4 py-2 text-sm font-semibold text-white">⬇ Baixar planilha C6 ({aPagar.filter((r) => r.pix).length} Pix)</button>
              </form>
            </div>
          </Cartao>
          <p className="mb-2 text-xs text-concreto-500">Clique no nome para ver a conta completa.</p>
          {aPagar.map((r) => <Extrato key={r.id} r={r} />)}
        </>)}

        {simul.length > 0 && (<>
          <Cartao className="mb-3 mt-8 border-2 border-dashed border-concreto-400" titulo="2. Simulações (não é pagamento)">
            <div>
              <div className="text-sm text-concreto-600">Quanto custaria desligar antes do fim da experiência (valor final por Pix)</div>
              <div className="font-mono text-4xl font-bold text-concreto-700">{reais(soma(simul, (r) => r.liquido))}</div>
              <ul className="mt-2 space-y-0.5 text-sm">
                {simul.map((r) => <li key={r.id} className="flex justify-between gap-6"><span>{r.nome}</span><span className="font-mono font-semibold">{reais(r.liquido)}</span></li>)}
              </ul>
              <p className="mt-2 text-xs text-concreto-500">+ multa de 40% do FGTS por guia: {reais(soma(simul, (r) => r.fgts.multa40))} · custo total da CAD: <b>{reais(soma(simul, (r) => r.liquido + r.fgts.multa40))}</b></p>
              <p className="mt-1 text-xs text-concreto-500">Inclui a multa do art. 479 (metade dos dias que faltavam até o fim do contrato). Nada aqui é pago e a planilha do C6 não inclui as simulações.</p>
            </div>
          </Cartao>
          <p className="mb-2 text-xs text-concreto-500">Clique no nome para ver a conta completa.</p>
          {simul.map((r) => <Extrato key={r.id} r={r} />)}
        </>)}
      </>)}
    </>
  );
}
