'use client';
import { useState, useTransition } from 'react';
import { ativarPagamento, cancelarAssinaturaAcao } from './acoes';

export function AtivarPagamento() {
  const [carregando, start] = useTransition();
  const [resultado, setResultado] = useState<{ ok?: boolean; erro?: string } | null>(null);
  return (
    <div>
      <button
        type="button"
        disabled={carregando}
        onClick={() => start(async () => { const r = await ativarPagamento(); setResultado(r); })}
        className="rounded-md bg-sinal-500 px-4 py-2 text-sm font-semibold text-white hover:bg-sinal-600 disabled:opacity-50"
      >
        {carregando ? 'Conectando ao Asaas…' : 'Ativar pagamento (Asaas)'}
      </button>
      {resultado?.erro && <p className="mt-2 text-xs text-atraso-700">{resultado.erro}</p>}
      {resultado?.ok && <p className="mt-2 text-xs text-sinal-700">Pagamento ativado. A próxima fatura vai aparecer em instantes.</p>}
    </div>
  );
}

export function CancelarAssinatura() {
  const [mostrar, setMostrar] = useState(false);
  if (!mostrar) {
    return (
      <button type="button" onClick={() => setMostrar(true)}
        className="text-xs text-atraso-700 underline">
        Cancelar assinatura
      </button>
    );
  }
  return (
    <form action={cancelarAssinaturaAcao} className="flex flex-col gap-2 rounded-md border border-atraso-300 bg-atraso-50 p-3">
      <p className="text-sm text-atraso-800"><b>Tem certeza?</b> A cobrança recorrente para e você perde acesso no fim do ciclo atual. Os dados ficam em modo readonly por 60 dias.</p>
      <input name="motivo" placeholder="Motivo (opcional)" className="rounded border border-atraso-300 px-2 py-1 text-sm" />
      <div className="flex gap-2">
        <button type="submit" className="rounded bg-atraso-700 px-3 py-1 text-sm font-semibold text-white">Confirmar cancelamento</button>
        <button type="button" onClick={() => setMostrar(false)} className="rounded border border-concreto-300 px-3 py-1 text-sm">Desistir</button>
      </div>
    </form>
  );
}
