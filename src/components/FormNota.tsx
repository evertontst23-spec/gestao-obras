'use client';
import { useMemo, useState } from 'react';
import { UploadArquivo } from './UploadArquivo';
import { Campo } from './ui';
import { registrarNota } from '@/app/(app)/financeiro/notas/acoes';

type Op = { id: string | number; codigo?: string; nome: string };
const paraNum = (v: string) => { const n = Number(String(v).replace(/\./g, '').replace(',', '.')); return Number.isFinite(n) ? n : 0; };
const brl = (n: number) => n.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

export function FormNota({ obras, categorias, hoje }: { obras: Op[]; categorias: Op[]; hoje: string }) {
  const [pago, setPago] = useState(true);
  const [subtotal, setSubtotal] = useState('');
  const [desconto, setDesconto] = useState('');
  const total = useMemo(() => Math.max(0, paraNum(subtotal) - paraNum(desconto)), [subtotal, desconto]);
  const temDesconto = paraNum(desconto) > 0;
  return (
    <UploadArquivo pasta="sup/notas" acao={registrarNota} rotuloBotao="Registrar nota" exigirArquivo={false}>
      <Campo rotulo="Tipo da nota"><select name="categoria_id" required className="entrada" defaultValue="">
        <option value="" disabled>Escolha…</option>{categorias.map((c) => <option key={c.id} value={c.id}>{c.nome}</option>)}</select></Campo>
      <Campo rotulo="Obra (centro de custo)"><select name="obra_id" required className="entrada" defaultValue="">
        <option value="" disabled>Escolha…</option>{obras.map((o) => <option key={o.id} value={o.id}>{o.codigo} — {o.nome}</option>)}</select></Campo>
      <Campo rotulo="Estabelecimento / fornecedor"><input name="estabelecimento" required minLength={2} className="entrada" placeholder="ex.: Restaurante da Esquina, Casa do Construtor" /></Campo>
      <Campo rotulo="O que foi (opcional)"><input name="descricao" className="entrada" placeholder="ex.: almoço de 8 funcionários, parafusos e buchas" /></Campo>
      <div className="grid grid-cols-3 gap-3">
        <Campo rotulo={temDesconto ? 'Subtotal (R$)' : 'Valor (R$)'}>
          <input inputMode="decimal" placeholder="0,00" className="entrada" value={subtotal} onChange={(e) => setSubtotal(e.target.value)} required />
        </Campo>
        <Campo rotulo="Desconto (R$)">
          <input name="desconto" inputMode="decimal" placeholder="0,00" className="entrada" value={desconto} onChange={(e) => setDesconto(e.target.value)} />
        </Campo>
        <Campo rotulo="Data da nota"><input type="date" name="data_nota" required defaultValue={hoje} max={hoje} className="entrada" /></Campo>
      </div>
      {/* valor final que vai pro RPC (subtotal − desconto). Se desconto = 0, é igual ao que o usuário digitou. */}
      <input type="hidden" name="valor" value={brl(total)} />
      {temDesconto && (
        <p className="rounded-md bg-ok-50 px-3 py-2 text-sm text-ok-800">
          Total a pagar: <b className="font-mono">R$ {brl(total)}</b>
          <span className="ml-2 text-xs text-ok-700">(subtotal R$ {brl(paraNum(subtotal))} − desconto R$ {brl(paraNum(desconto))})</span>
        </p>
      )}
      <Campo rotulo="Nº da nota / cupom (opcional)"><input name="documento_numero" className="entrada" /></Campo>
      <label className="flex items-center gap-2 text-sm"><input type="checkbox" name="pago" checked={pago} onChange={(e) => setPago(e.target.checked)} /> Já foi paga</label>
      {pago
        ? <Campo rotulo="Forma de pagamento"><select name="forma_pagamento" className="entrada"><option>PIX</option><option>Cartão</option><option>Dinheiro</option><option>Boleto</option><option>TED</option></select></Campo>
        : <Campo rotulo="Vencimento"><input type="date" name="vencimento" required defaultValue={hoje} className="entrada" /></Campo>}
      <p className="text-xs text-concreto-500">Anexe a foto ou o PDF da nota. O desconto fica registrado junto para relatório.</p>
    </UploadArquivo>
  );
}
