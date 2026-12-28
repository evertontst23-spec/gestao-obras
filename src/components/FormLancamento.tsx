'use client';
import { useState } from 'react';
import { UploadArquivo } from './UploadArquivo';
import { Campo } from './ui';
import { CATEGORIAS_DESPESA, CATEGORIAS_RECEITA } from '@/lib/dominio';
import { anexarBoleto, anexarComprovante, criarLancamento, liquidarLancamento } from '@/app/(app)/financeiro/acoes';

type Op = { id: string; codigo?: string; nome: string };
export function FormLancamento({ obras, fornecedores, hoje, obraFixa, restrito = false }: { obras: Op[]; fornecedores: Op[]; hoje: string; obraFixa?: string; restrito?: boolean }) {
  const [tipo, setTipo] = useState<'despesa' | 'receita'>('despesa');
  const [pago, setPago] = useState(false);
  const [obraModo, setObraModo] = useState<'lista' | 'nova'>('lista');
  const cats = tipo === 'despesa' ? CATEGORIAS_DESPESA : CATEGORIAS_RECEITA;
  return (
    <UploadArquivo pasta="fin/docs" acao={criarLancamento} rotuloBotao="Registrar lançamento" exigirArquivo={false}>
      <input type="hidden" name="tipo" value={tipo} />
      {restrito && <input type="hidden" name="restrito" value="on" />}
      <div className="grid grid-cols-2 gap-1 rounded-md bg-concreto-100 p-1 text-sm font-semibold">
        {(['despesa', 'receita'] as const).map((t) => (
          <button key={t} type="button" onClick={() => setTipo(t)} className={`min-h-[40px] rounded ${tipo === t ? (t === 'despesa' ? 'bg-atraso-500 text-white' : 'bg-ok-500 text-white') : 'text-concreto-700'}`}>
            {t === 'despesa' ? 'A pagar' : 'A receber'}</button>))}
      </div>
      <Campo rotulo="Descrição"><input name="descricao" required minLength={3} className="entrada" placeholder={tipo === 'despesa' ? 'ex.: Aluguel de andaimes — outubro' : 'ex.: Venda de sobra de material'} /></Campo>
      <div className="grid grid-cols-2 gap-3">
        <Campo rotulo="Categoria"><select name="categoria" required className="entrada" key={tipo}>{Object.entries(cats).filter(([k]) => !['medicao', 'retencao_tecnica'].includes(k)).map(([k, r]) => <option key={k} value={k}>{r}</option>)}</select></Campo>
        <Campo rotulo="Valor (R$)"><input name="valor" required inputMode="decimal" placeholder="0,00" className="entrada" /></Campo>
        <Campo rotulo="Vencimento"><input type="date" name="vencimento" required defaultValue={hoje} className="entrada" /></Campo>
        <Campo rotulo="Competência"><input type="date" name="competencia" defaultValue={hoje} className="entrada" /></Campo>
      </div>
      {obraFixa ? <input type="hidden" name="obra_id" value={obraFixa} /> : (
        <Campo rotulo="Obra (centro de custo)">
          <div className="mb-2 flex gap-1 rounded-md bg-concreto-100 p-1 text-xs font-semibold">
            <button type="button" onClick={() => setObraModo('lista')}
              className={`flex-1 min-h-[32px] rounded ${obraModo === 'lista' ? 'bg-superficie text-concreto-900 shadow-sm' : 'text-concreto-600'}`}>
              Selecionar da lista
            </button>
            <button type="button" onClick={() => setObraModo('nova')}
              className={`flex-1 min-h-[32px] rounded ${obraModo === 'nova' ? 'bg-sinal-500 text-white shadow-sm' : 'text-concreto-600'}`}>
              + Nova obra (digitar)
            </button>
          </div>
          {obraModo === 'lista' ? (
            <select name="obra_id" className="entrada">
              <option value="">Administração central</option>
              {obras.map((o) => <option key={o.id} value={o.id}>{o.codigo} — {o.nome}</option>)}
            </select>
          ) : (
            <>
              <input name="obra_nova_nome" className="entrada" placeholder="Ex.: Reforma do Mercado da Boa Vista" required={obraModo === 'nova'} />
              <p className="mt-1 text-xs text-concreto-500">A obra será criada automaticamente no sistema e o lançamento vinculado a ela.</p>
            </>
          )}
        </Campo>)}
      {tipo === 'despesa'
        ? <>
            <Campo rotulo="Fornecedor"><select name="fornecedor_id" className="entrada"><option value="">—</option>{fornecedores.map((f) => <option key={f.id} value={f.id}>{f.nome}</option>)}</select></Campo>
            <Campo rotulo="Chave Pix (opcional)" dica="Entra na planilha do C6. Em branco, usa a chave do fornecedor."><input name="pix" className="entrada" placeholder="CPF/CNPJ, celular, e-mail ou chave aleatória" /></Campo>
          </>
        : <Campo rotulo="Pagador"><input name="favorecido" className="entrada" /></Campo>}
      <Campo rotulo="Nº do documento (NF, boleto, contrato)"><input name="documento_numero" className="entrada" /></Campo>
      <label className="flex items-center gap-2 text-sm"><input type="checkbox" name="liquidado" checked={pago} onChange={(e) => setPago(e.target.checked)} /> Já {tipo === 'despesa' ? 'pago' : 'recebido'}</label>
      {pago && <div className="grid grid-cols-2 gap-3">
        <Campo rotulo="Data"><input type="date" name="liquidado_em" defaultValue={hoje} max={hoje} className="entrada" /></Campo>
        <Campo rotulo="Forma"><select name="forma_pagamento" className="entrada"><option>PIX</option><option>Boleto</option><option>TED</option><option>Dinheiro</option><option>Cartão</option><option>Cheque</option></select></Campo>
      </div>}
    </UploadArquivo>
  );
}

export function FormBaixa({ id, tipo, valor, hoje }: { id: string; tipo: string; valor: number; hoje: string }) {
  return (
    <UploadArquivo pasta="fin/comprovantes" acao={liquidarLancamento} rotuloBotao={tipo === 'despesa' ? 'Registrar pagamento' : 'Registrar recebimento'} exigirArquivo={false}>
      <input type="hidden" name="id" value={id} />
      <div className="grid grid-cols-2 gap-3">
        <Campo rotulo="Data"><input type="date" name="data" required defaultValue={hoje} max={hoje} className="entrada" /></Campo>
        <Campo rotulo="Valor pago (R$)" dica="Vazio = valor do título"><input name="valor" inputMode="decimal" placeholder={valor.toLocaleString('pt-BR', { minimumFractionDigits: 2 })} className="entrada" /></Campo>
      </div>
      <Campo rotulo="Forma"><select name="forma" className="entrada"><option>PIX</option><option>Boleto</option><option>TED</option><option>Dinheiro</option><option>Cartão</option><option>Cheque</option></select></Campo>
      <p className="text-xs text-concreto-500">Anexe o comprovante (foto ou PDF).</p>
    </UploadArquivo>
  );
}

/** Comprovante de pagamento anexado depois da baixa (foto, PDF ou ZIP). */
export function FormComprovante({ id, temComprovante }: { id: string; temComprovante: boolean }) {
  return (
    <UploadArquivo pasta="fin/comprovantes" acao={anexarComprovante} rotuloBotao={temComprovante ? 'Trocar comprovante' : 'Anexar comprovante'}
      accept="image/*,application/pdf,application/zip,application/x-zip-compressed,.zip">
      <input type="hidden" name="id" value={id} />
      <p className="text-xs text-concreto-500">Tire a foto, escolha o PDF ou o ZIP do comprovante. Fica guardado aqui no lançamento.</p>
    </UploadArquivo>
  );
}

/** Upload de boleto — disponível enquanto o lançamento está em aberto. */
export function FormBoleto({ id, temBoleto }: { id: string; temBoleto: boolean }) {
  return (
    <UploadArquivo pasta="fin/boletos" acao={anexarBoleto} rotuloBotao={temBoleto ? 'Trocar boleto' : 'Anexar boleto'}>
      <input type="hidden" name="id" value={id} />
      <p className="text-xs text-concreto-500">{temBoleto ? 'Substituir o boleto já anexado.' : 'Tire a foto ou escolha o PDF do boleto para este lançamento.'}</p>
    </UploadArquivo>
  );
}
