'use client';
import { useMemo, useState } from 'react';
import { reais } from '@/lib/dominio';

export type LinhaResumo = {
  id: string;
  rotulo: string;
  pessoas?: number;
  valor: number;
  grupo: 'funcionarios' | 'encargos';
};

export function ResumoWellington({ linhas, adtoPago }: { linhas: LinhaResumo[]; adtoPago: number }) {
  // por padrão, tudo marcado
  const [marcadas, setMarcadas] = useState<Set<string>>(() => new Set(linhas.map((l) => l.id)));

  const total = useMemo(() => linhas.filter((l) => marcadas.has(l.id)).reduce((s, l) => s + l.valor, 0), [linhas, marcadas]);
  const pessoas = useMemo(() => linhas.filter((l) => marcadas.has(l.id)).reduce((s, l) => s + (l.pessoas ?? 0), 0), [linhas, marcadas]);

  const todas = () => setMarcadas(new Set(linhas.map((l) => l.id)));
  const nenhuma = () => setMarcadas(new Set());
  const soFuncionarios = () => setMarcadas(new Set(linhas.filter((l) => l.grupo === 'funcionarios').map((l) => l.id)));
  const soEncargos = () => setMarcadas(new Set(linhas.filter((l) => l.grupo === 'encargos').map((l) => l.id)));

  const alterna = (id: string) => setMarcadas((s) => {
    const n = new Set(s);
    if (n.has(id)) n.delete(id); else n.add(id);
    return n;
  });

  return (
    <div>
      <div className="nao-imprimir mb-3 flex flex-wrap gap-2 text-xs">
        <span className="font-semibold text-concreto-600">Calcular com:</span>
        <button type="button" onClick={todas} className="rounded-md border border-concreto-300 bg-superficie px-3 py-1 font-semibold hover:border-sinal-400">Tudo</button>
        <button type="button" onClick={soFuncionarios} className="rounded-md border border-concreto-300 bg-superficie px-3 py-1 font-semibold hover:border-sinal-400">Só funcionários</button>
        <button type="button" onClick={soEncargos} className="rounded-md border border-concreto-300 bg-superficie px-3 py-1 font-semibold hover:border-sinal-400">Só encargos</button>
        <button type="button" onClick={nenhuma} className="rounded-md border border-concreto-300 bg-superficie px-3 py-1 font-semibold text-concreto-500 hover:border-atraso-400 hover:text-atraso-700">Nenhum</button>
      </div>

      <table className="tabela text-sm">
        <thead><tr>
          <th className="w-8 nao-imprimir"></th>
          <th>O que vai ser pago</th>
          <th className="text-right">Pessoas</th>
          <th className="text-right">Valor</th>
        </tr></thead>
        <tbody>
          {linhas.map((l) => {
            const ativa = marcadas.has(l.id);
            return (
              <tr key={l.id} onClick={() => alterna(l.id)} className={`cursor-pointer ${ativa ? '' : 'text-concreto-400 line-through'}`}>
                <td className="nao-imprimir">
                  <input type="checkbox" checked={ativa} onChange={() => alterna(l.id)} onClick={(e) => e.stopPropagation()} className="h-4 w-4" />
                </td>
                <td>{l.rotulo}</td>
                <td className="text-right font-mono text-xs">{l.pessoas ?? ''}</td>
                <td className="text-right font-mono">{reais(l.valor)}</td>
              </tr>
            );
          })}
          <tr className="bg-ok-50 text-base font-bold">
            <td className="nao-imprimir"></td>
            <td>TOTAL — selecionado</td>
            <td className="text-right font-mono">{pessoas > 0 ? pessoas : ''}</td>
            <td className="text-right font-mono text-ok-700">{reais(total)}</td>
          </tr>
        </tbody>
      </table>
      <p className="mt-3 text-xs text-concreto-500">
        Marque ou desmarque as linhas para ver o valor somado só do que interessa. Adto de 20/11 já pago: <b>{reais(adtoPago)}</b> — <b>não</b> entra no total porque já saiu.
      </p>
    </div>
  );
}
