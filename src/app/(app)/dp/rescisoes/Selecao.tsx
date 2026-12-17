'use client';

import { useState } from 'react';
import { reais } from '@/lib/dominio';

type Item = { id: string; nome: string; liquido: number; fgtsMes: number; multa40: number; pix: boolean; trct: number | null; porFora: number };

/** Lista das rescisões a pagar com caixinha para escolher quem entra no total e na planilha do C6. */
export function SelecaoRescisoes({ itens }: { itens: Item[] }) {
  const [marcados, setMarcados] = useState<Set<string>>(() => new Set(itens.map((i) => i.id)));
  const alternar = (id: string) => setMarcados((s) => { const n = new Set(s); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  const todos = marcados.size === itens.length;
  const sel = itens.filter((i) => marcados.has(i.id));
  const soma = (k: (i: Item) => number) => sel.reduce((s, i) => s + k(i), 0);
  const comPix = sel.filter((i) => i.pix).length;

  return (
    <div className="flex flex-wrap items-start justify-between gap-6">
      <div className="min-w-[320px] flex-1">
        <div className="text-sm text-concreto-600">Total a pagar por Pix aos selecionados ({sel.length} de {itens.length})</div>
        <div className="font-mono text-4xl font-bold text-sinal-700">{reais(soma((i) => i.liquido))}</div>

        <label className="nao-imprimir mt-3 flex cursor-pointer items-center gap-2 border-b border-concreto-200 pb-1 text-xs font-semibold text-concreto-600">
          <input type="checkbox" className="h-4 w-4 accent-teal-700" checked={todos}
            onChange={() => setMarcados(todos ? new Set() : new Set(itens.map((i) => i.id)))} />
          {todos ? 'Desmarcar todos' : 'Marcar todos'}
        </label>
        <ul className="mt-1 space-y-0.5 text-sm">
          {itens.map((i) => (
            <li key={i.id}>
              <label className={`flex cursor-pointer items-center gap-2 rounded px-1 py-0.5 hover:bg-concreto-50 ${marcados.has(i.id) ? '' : 'text-concreto-400 line-through'}`}>
                <input type="checkbox" className="h-4 w-4 accent-teal-700" checked={marcados.has(i.id)} onChange={() => alternar(i.id)} />
                <span className="flex-1">{i.nome}{i.porFora > 0 && <span className="ml-1 text-xs text-atencao-800">(TRCT {reais(i.trct ?? 0)} + multa por fora {reais(i.porFora)})</span>}</span>
                <span className="font-mono font-semibold">{reais(i.liquido)}</span>
              </label>
            </li>
          ))}
        </ul>

        <table className="mt-3 w-full text-sm">
          <tbody>
            <tr><td className="text-concreto-600">Pix aos funcionários</td><td className="text-right font-mono font-semibold">{reais(soma((i) => i.liquido))}</td></tr>
            {soma((i) => i.porFora) > 0 && <tr><td className="pl-3 text-xs text-concreto-500">sendo rescisões pela contabilidade (TRCT) {reais(soma((i) => i.liquido - i.porFora))} + multas art. 479 por fora {reais(soma((i) => i.porFora))}</td><td></td></tr>}
            <tr><td className="text-concreto-600">FGTS 8% do mês (guia)</td><td className="text-right font-mono">{reais(soma((i) => i.fgtsMes))}</td></tr>
            <tr><td className="text-concreto-600">Multa 40% do FGTS (guia)</td><td className="text-right font-mono">{reais(soma((i) => i.multa40))}</td></tr>
            <tr className="border-t-2 border-concreto-300 font-bold"><td>Custo total da CAD</td><td className="text-right font-mono text-sinal-700">{reais(soma((i) => i.liquido + i.fgtsMes + i.multa40))}</td></tr>
          </tbody>
        </table>
      </div>

      <form className="nao-imprimir flex flex-wrap items-end gap-2" action="/dp/rescisoes/c6" method="get">
        {sel.map((i) => <input key={i.id} type="hidden" name="id" value={i.id} />)}
        <label><span className="mb-1 block text-xs font-semibold text-concreto-700">Data do pagamento</span>
          <input type="date" name="data" defaultValue="2026-12-18" className="entrada w-auto" /></label>
        <button disabled={!comPix} className="h-[42px] rounded-md bg-teal-700 px-4 py-2 text-sm font-semibold text-white disabled:opacity-40">
          ⬇ Baixar planilha C6 dos selecionados ({comPix} Pix)
        </button>
      </form>
    </div>
  );
}
