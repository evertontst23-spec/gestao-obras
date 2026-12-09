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

export function ResumoWellington({ linhas, adtoPago, mes }: { linhas: LinhaResumo[]; adtoPago: number; mes: string }) {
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

      <GerarPlanilhaC6 mes={mes} marcadas={marcadas} />
    </div>
  );
}

function GerarPlanilhaC6({ mes, marcadas }: { mes: string; marcadas: Set<string> }) {
  const [dataPg, setDataPg] = useState(() => {
    // próxima data útil padrão: dia 5 do mês seguinte
    const [a, m] = mes.split('-').map(Number);
    const prox = new Date(Date.UTC(a, m, 5));
    return prox.toISOString().slice(0, 10);
  });

  // só categorias de funcionários (FGTS/INSS não vão por Pix, são GPS/GRF)
  // diferenca_ret também vai pela planilha C6 (Pix direto pra pessoa como complemento)
  const catsFuncionarios = ['clt', 'pj', 'acordo', 'terceiros', 'diferenca_ret'];
  const catsSelecionadas = catsFuncionarios.filter((c) => marcadas.has(c));
  const semCat = catsSelecionadas.length === 0;
  const [a, m, d] = dataPg.split('-');
  const dataBr = `${d}/${m}/${a}`;
  const href = semCat ? '#' : `/dp/fechamento/c6?mes=${mes}&data=${encodeURIComponent(dataBr)}&cats=${catsSelecionadas.join(',')}`;

  return (
    <div className="nao-imprimir mt-5 rounded-lg border-2 border-sinal-400 bg-sinal-50/50 p-4">
      <div className="mb-2 flex items-start gap-3">
        <div className="text-xl">📥</div>
        <div className="flex-1">
          <div className="font-semibold text-concreto-800">Gerar planilha do C6 Bank — só o que está marcado</div>
          <p className="mt-1 text-xs text-concreto-600">
            Exporta a planilha de Pix em massa (modelo oficial do C6) apenas dos funcionários nas categorias marcadas acima.
            Só inclui quem tem chave Pix cadastrada. Encargos (FGTS/INSS) não entram aqui — são pagos pela GPS/GRF separada.
          </p>
        </div>
      </div>
      <div className="mt-3 flex flex-wrap items-end gap-3">
        <label className="text-xs">
          <div className="mb-1 font-semibold text-concreto-700">Data do pagamento</div>
          <input type="date" value={dataPg} onChange={(e) => setDataPg(e.target.value)} className="entrada w-auto py-1.5" />
        </label>
        <div className="text-xs text-concreto-600">
          <div className="mb-1 font-semibold text-concreto-700">Categorias marcadas</div>
          <div className="flex gap-1 flex-wrap">
            {catsSelecionadas.length > 0 ? catsSelecionadas.map((c) => (
              <span key={c} className="rounded-md bg-sinal-100 px-2 py-0.5 text-[11px] font-semibold text-sinal-800 uppercase">
                {c === 'clt' ? 'CLT' : c === 'pj' ? 'PJ' : c === 'acordo' ? 'Contrato' : c === 'diferenca_ret' ? 'Dif. retroativa' : 'Terceiros'}
              </span>
            )) : <span className="text-atraso-700">Marque pelo menos uma categoria</span>}
          </div>
        </div>
        <a href={semCat ? undefined : href}
          onClick={(e) => { if (semCat) e.preventDefault(); }}
          className={`rounded-md border px-4 py-2 text-sm font-semibold transition ${semCat ? 'cursor-not-allowed border-concreto-300 bg-concreto-100 text-concreto-400' : 'border-sinal-600 bg-sinal-600 text-white hover:bg-sinal-700'}`}>
          Baixar planilha C6 (.xlsx)
        </a>
      </div>
      <p className="mt-2 text-[11px] text-concreto-500">
        Limite: até 100 pagamentos por arquivo. Se der erro de limite, divida em duas levas.
      </p>
    </div>
  );
}
