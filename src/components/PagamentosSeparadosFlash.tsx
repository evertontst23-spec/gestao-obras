'use client';
import { useState } from 'react';
import { Botao, FormAcao } from '@/components/formulario';
import { reais } from '@/lib/dominio';
import { marcarPagoBeneficio } from '@/app/(app)/dp/beneficios/acoes';

export type LinhaSeparada = {
  func_id: string; nome: string; empresa: string; alim: number; pass: number;
  pix: string | null; pixEmpresa: string | null; viaEmpresa: boolean;
  linhasIds: number[]; linhasPagasIds: number[]; pagoEm: string | null;
};

const total = (l: LinhaSeparada) => Math.round((l.alim + l.pass) * 100) / 100;

export function PagamentosSeparadosFlash({ linhas }: { linhas: LinhaSeparada[] }) {
  const [copiado, setCopiado] = useState<string | null>(null);
  const copiar = async (texto: string, id: string) => {
    try { await navigator.clipboard.writeText(texto); setCopiado(id); setTimeout(() => setCopiado(null), 1500); } catch { /* noop */ }
  };

  // agrupa por empresa
  const grupos = new Map<string, LinhaSeparada[]>();
  for (const l of linhas) {
    const g = grupos.get(l.empresa) ?? [];
    g.push(l); grupos.set(l.empresa, g);
  }
  const ordenado = [...grupos.entries()].sort((a, b) => a[0].localeCompare(b[0]));
  const totGeral = linhas.reduce((s, l) => s + total(l), 0);
  const pendentes = linhas.filter((l) => !l.pagoEm).reduce((s, l) => s + total(l), 0);

  return (
    <div className="space-y-5">
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        <div className="rounded-lg border border-concreto-200 bg-elevada p-3">
          <div className="text-xs font-medium text-concreto-500">Total do grupo</div>
          <div className="mt-1 font-mono text-xl font-bold text-concreto-900">{reais(totGeral)}</div>
          <div className="mt-0.5 text-xs text-concreto-500">{linhas.length} pessoa(s), {grupos.size} empresa(s)</div>
        </div>
        <div className="rounded-lg border border-atencao-200 bg-atencao-50 p-3">
          <div className="text-xs font-medium text-atencao-800">A pagar ainda</div>
          <div className="mt-1 font-mono text-xl font-bold text-atencao-800">{reais(pendentes)}</div>
        </div>
        <div className="rounded-lg border border-ok-200 bg-ok-50 p-3">
          <div className="text-xs font-medium text-ok-700">Já pago</div>
          <div className="mt-1 font-mono text-xl font-bold text-ok-700">{reais(totGeral - pendentes)}</div>
        </div>
      </div>

      {ordenado.map(([empresa, pessoas]) => {
        const totEmp = pessoas.reduce((s, l) => s + total(l), 0);
        return (
          <div key={empresa} className="overflow-hidden rounded-lg border border-concreto-200 bg-superficie">
            <div className="flex items-center justify-between border-b border-concreto-200 bg-concreto-50 px-4 py-2 text-sm">
              <b className="font-semibold text-concreto-800">{empresa}</b>
              <span className="font-mono text-concreto-700">{reais(totEmp)} · {pessoas.length} pessoa(s)</span>
            </div>
            <div className="overflow-x-auto">
              <table className="tabela">
                <thead>
                  <tr>
                    <th>Funcionário</th>
                    <th className="text-right">Alimentação</th>
                    <th className="text-right">Passagem</th>
                    <th className="text-right">Total</th>
                    <th>Chave Pix</th>
                    <th className="text-right">Ação</th>
                  </tr>
                </thead>
                <tbody>
                  {pessoas.map((l) => {
                    const tot = total(l);
                    const pix = l.viaEmpresa ? l.pixEmpresa : l.pix;
                    const paraPix = l.viaEmpresa ? 'empresa' : 'funcionario';
                    const pendente = !l.pagoEm;
                    return (
                      <tr key={l.func_id} className={pendente ? '' : 'bg-ok-50/30'}>
                        <td><b className="font-semibold">{l.nome}</b>
                          <div className="text-xs text-concreto-500">
                            {l.viaEmpresa ? '→ Pix vai para a empresa' : '→ Pix direto ao funcionário'}
                          </div>
                        </td>
                        <td className="whitespace-nowrap text-right font-mono">{reais(l.alim)}</td>
                        <td className="whitespace-nowrap text-right font-mono">{reais(l.pass)}</td>
                        <td className="whitespace-nowrap text-right font-mono font-semibold">{reais(tot)}</td>
                        <td className="min-w-[14rem]">
                          {pix ? (
                            <div className="flex items-center gap-2">
                              <code className="truncate rounded bg-concreto-100 px-2 py-0.5 text-xs" title={pix}>{pix}</code>
                              <button type="button" className="shrink-0 text-xs text-sinal-600 hover:text-sinal-800" onClick={() => copiar(pix, l.func_id)}>
                                {copiado === l.func_id ? '✓' : 'copiar'}
                              </button>
                            </div>) : <span className="text-xs text-atraso-700">sem chave</span>}
                        </td>
                        <td className="whitespace-nowrap text-right">
                          {pendente ? (
                            <FormAcao acao={marcarPagoBeneficio}>
                              <input type="hidden" name="linhas" value={l.linhasIds.join(',')} />
                              <input type="hidden" name="pago" value="1" />
                              <input type="hidden" name="para" value={paraPix} />
                              <Botao variante="sucesso" className="px-3 py-1 text-xs">✓ já paguei</Botao>
                            </FormAcao>
                          ) : (
                            <FormAcao acao={marcarPagoBeneficio}>
                              <input type="hidden" name="linhas" value={l.linhasPagasIds.join(',')} />
                              <input type="hidden" name="pago" value="0" />
                              <Botao variante="secundario" className="px-3 py-1 text-xs">↩ desfazer</Botao>
                            </FormAcao>)}
                        </td>
                      </tr>);
                  })}
                </tbody>
              </table>
            </div>
          </div>);
      })}
    </div>);
}
