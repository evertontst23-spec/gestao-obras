'use client';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useMemo, useState, useTransition } from 'react';
import { Selo } from '@/components/ui';
import { UploadArquivo } from '@/components/UploadArquivo';
import { darBaixaContas, cancelarLancamento } from '@/app/(app)/financeiro/acoes';
import { CATEGORIAS_FIN, ORIGEM_LANC, codLanc, reais, situacaoLanc } from '@/lib/dominio';
import { data, hojeISO } from '@/lib/formato';

export type SRow = {
  id: string; vencimento: string; descricao: string; numero: number; categoria: string;
  origem: string; tipo: 'receita' | 'despesa'; valor: number; valor_liquidado: number | null; status: string;
  boleto: boolean; comprovante: boolean; pix: string | null;
  fornecedor: string | null; favorecido: string | null; obra: string;
  pagavel: boolean; temChave: boolean;
};
export type SGrupoPag = { kind: 'pag'; key: string; pag: string; titulo: string; count: number; quem: string; obra: string; venc: string; valor: number; cor: string; rotulo: string };
export type SGrupoTransf = { kind: 'transf'; key: string; venc: string; material: string; fluxo: string; obra: string; valor: number; recebeu: boolean };
export type SGrupo = SGrupoPag | SGrupoTransf | { kind: 'row'; key: string; row: SRow };

const linhaFn = (l: SRow, aoRemover?: (id: string, descricao: string) => void, removendo?: string | null) => {
  const s = situacaoLanc(l, hojeISO());
  const podeRemover = l.status === 'aberto' && l.origem !== 'oc' && l.origem !== 'bm';
  return (
    <>
      <td className="whitespace-nowrap font-mono text-sm">{data(l.vencimento)}</td>
      <td><Link href={`/financeiro/lancamentos/${l.id}`} className="link">{l.descricao}</Link>
        <div className="text-xs text-concreto-500">{codLanc(l.numero)} • {CATEGORIAS_FIN[l.categoria]}{l.fornecedor ? ` • ${l.fornecedor}` : l.favorecido ? ` • ${l.favorecido}` : ''}{l.origem !== 'manual' && ` • via ${ORIGEM_LANC[l.origem]}`}</div></td>
      <td className="whitespace-nowrap text-xs">{l.obra}</td>
      <td className={`whitespace-nowrap text-right font-mono font-semibold ${l.tipo === 'receita' ? 'text-ok-700' : 'text-atraso-700'}`}>{l.tipo === 'receita' ? '+' : '−'}{reais(l.valor)}</td>
      <td className="whitespace-nowrap"><Selo cor={s.cor}>{s.rotulo}</Selo>
        {l.status === 'aberto' && l.tipo === 'despesa' && (l.boleto
          ? <span className="ml-1 text-xs text-ok-700" title="Boleto anexado">📄</span>
          : <Link href={`/financeiro/lancamentos/${l.id}`} className="ml-1 text-[11px] font-semibold text-atencao-800">sem boleto</Link>)}
        {l.status === 'liquidado' && l.tipo === 'despesa' && (l.comprovante
          ? <span className="ml-1 text-xs text-ok-700" title="Comprovante anexado">📎</span>
          : <Link href={`/financeiro/lancamentos/${l.id}`} className="ml-1 text-[11px] font-semibold text-atencao-800">sem comprovante</Link>)}</td>
      <td className="whitespace-nowrap text-right">
        {podeRemover && aoRemover && (
          <button
            type="button"
            onClick={() => aoRemover(l.id, l.descricao)}
            disabled={removendo === l.id}
            className="rounded px-1.5 py-0.5 text-xs font-semibold text-atraso-700 hover:bg-atraso-50 disabled:opacity-50"
            title="Remover este lançamento (precisa informar um motivo)"
            aria-label={`Remover ${l.descricao}`}
          >
            {removendo === l.id ? '…' : '× remover'}
          </button>)}
      </td>
    </>
  );
};

type Ordem = 'venc_asc' | 'venc_desc' | 'valor_asc' | 'valor_desc';
type Filtros = { tipo?: string; situacao?: string; obra?: string; mes?: string; restrito?: string; q?: string; ordem?: string; venc_de?: string; venc_ate?: string; valor_min?: string; valor_max?: string };

function construirUrl(filtros: Filtros, nova: Partial<Filtros>) {
  const q = new URLSearchParams();
  const merged: Filtros = { ...filtros, ...nova };
  (Object.keys(merged) as (keyof Filtros)[]).forEach((k) => {
    const v = merged[k]; if (typeof v === 'string' && v.length > 0) q.set(k, v);
  });
  const s = q.toString();
  return s ? `/financeiro/lancamentos?${s}` : '/financeiro/lancamentos';
}
function CabecalhoOrdem({ rotulo, colOrdem, atual, filtros, align = 'left' }: { rotulo: string; colOrdem: 'venc' | 'valor'; atual: Ordem; filtros: Filtros; align?: 'left' | 'right' }) {
  const ascKey = (colOrdem + '_asc') as Ordem;
  const descKey = (colOrdem + '_desc') as Ordem;
  const ehAsc = atual === ascKey;
  const ehDesc = atual === descKey;
  const proxima: Ordem = ehAsc ? descKey : ascKey;
  const seta = ehAsc ? ' ▲' : ehDesc ? ' ▼' : ' ↕';
  const classe = `cursor-pointer select-none hover:text-sinal-700 ${ehAsc || ehDesc ? 'text-sinal-700' : ''}`;
  return (
    <Link href={construirUrl(filtros, { ordem: proxima })} className={classe} title={`Ordenar por ${rotulo.toLowerCase()}`}
      style={align === 'right' ? { display: 'inline-block', width: '100%', textAlign: 'right' } : undefined}>
      {rotulo}<span className="text-xs text-concreto-400">{seta}</span>
    </Link>);
}

/** Lista de contas com seleção: marca o que vai pagar, baixa a planilha do C6, anexa o comprovante e dá baixa em lote. */
export function ContasPagaveis({ grupos, totReceita, totDespesa, ordem = 'venc_asc', filtros = {}, obras = [], restrito = false }:
    { grupos: SGrupo[]; totReceita: number; totDespesa: number; ordem?: Ordem; filtros?: Filtros; obras?: { id: string; codigo: string }[]; restrito?: boolean }) {
  const [sel, setSel] = useState<Set<string>>(new Set());
  const [modo, setModo] = useState<'baixa' | null>(null);
  const [dataPg, setDataPg] = useState(hojeISO());
  const [removendo, setRemovendo] = useState<string | null>(null);
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  // estado "digitando" do input de texto (q, valor_min, valor_max, datas), para só filtrar
  // quando o usuario pausa (debounce curto) — selects/situação aplicam imediatamente.
  const [draftQ, setDraftQ] = useState(filtros.q ?? '');
  const [draftVencDe, setDraftVencDe] = useState(filtros.venc_de ?? '');
  const [draftVencAte, setDraftVencAte] = useState(filtros.venc_ate ?? '');
  const [draftValorMin, setDraftValorMin] = useState(filtros.valor_min ?? '');
  const [draftValorMax, setDraftValorMax] = useState(filtros.valor_max ?? '');

  function aplicar(nova: Partial<Filtros>) {
    const url = construirUrl({ ...filtros, restrito: restrito ? '1' : filtros.restrito }, nova);
    startTransition(() => router.push(url));
  }
  function aplicarBusca() {
    aplicar({ q: draftQ.trim() || undefined, venc_de: draftVencDe || undefined, venc_ate: draftVencAte || undefined,
             valor_min: draftValorMin || undefined, valor_max: draftValorMax || undefined });
  }
  const classeFiltro = 'entrada w-full px-1 py-0.5 text-[11px] font-normal text-concreto-800';

  async function removerLancamento(id: string, descricao: string) {
    const motivo = window.prompt(`Remover o lançamento "${descricao}"?\n\nO lançamento fica cancelado (com histórico); não some do banco.\nMotivo (mínimo 5 caracteres):`);
    if (motivo === null) return;
    const m = motivo.trim();
    if (m.length < 5) { alert('Informe um motivo com pelo menos 5 caracteres.'); return; }
    setRemovendo(id);
    const fd = new FormData();
    fd.append('id', id);
    fd.append('motivo', m);
    const res = await cancelarLancamento(null, fd);
    if (res && res.erro) {
      alert('Erro ao remover: ' + res.erro);
      setRemovendo(null);
      return;
    }
    window.location.reload();
  }

  const pagaveis = useMemo(() => grupos.flatMap((g) => (g.kind === 'row' && g.row.pagavel ? [g.row] : [])), [grupos]);
  const porId = useMemo(() => new Map(pagaveis.map((r) => [r.id, r])), [pagaveis]);
  const marcadas = [...sel].map((id) => porId.get(id)).filter(Boolean) as SRow[];
  const total = marcadas.reduce((s, r) => s + r.valor, 0);
  const semChave = marcadas.filter((r) => !r.temChave);
  const comChave = marcadas.filter((r) => r.temChave);
  const todasMarcadas = pagaveis.length > 0 && pagaveis.every((r) => sel.has(r.id));

  const alterna = (id: string) => setSel((s) => { const n = new Set(s); n.has(id) ? n.delete(id) : n.add(id); return n; });
  const marcarTodas = () => setSel(todasMarcadas ? new Set() : new Set(pagaveis.map((r) => r.id)));
  const limpar = () => { setSel(new Set()); setModo(null); };

  const baixarC6 = () => {
    if (!comChave.length) return;
    const ids = comChave.map((r) => r.id).join(',');
    window.location.href = `/financeiro/lancamentos/c6?ids=${ids}&data=${dataPg}`;
  };

  return (
    <>
      <div className="overflow-x-auto rounded-lg border border-concreto-200 bg-superficie"><table className="tabela">
        <thead>
          <tr>
            {pagaveis.length > 0 && <th className="w-8" rowSpan={2}><input type="checkbox" checked={todasMarcadas} onChange={marcarTodas} title="Marcar todas as pagáveis" aria-label="Marcar todas" /></th>}
            <th><CabecalhoOrdem rotulo="Vencimento" colOrdem="venc" atual={ordem} filtros={filtros} /></th>
            <th>Descrição</th>
            <th>Obra</th>
            <th className="text-right"><CabecalhoOrdem rotulo="Valor" colOrdem="valor" atual={ordem} filtros={filtros} align="right" /></th>
            <th>Situação</th>
            <th className="w-20"></th>
          </tr>
          <tr className="nao-imprimir bg-concreto-50 text-[11px] font-normal">
            {/* Vencimento: intervalo de datas */}
            <th className="px-1">
              <div className="flex flex-col gap-0.5">
                <input type="date" value={draftVencDe} className={classeFiltro}
                  title="Vencimento de"
                  onChange={(e) => { setDraftVencDe(e.target.value); startTransition(() => aplicar({ venc_de: e.target.value || undefined })); }} />
                <input type="date" value={draftVencAte} className={classeFiltro}
                  title="Vencimento até"
                  onChange={(e) => { setDraftVencAte(e.target.value); startTransition(() => aplicar({ venc_ate: e.target.value || undefined })); }} />
              </div>
            </th>
            {/* Descrição: busca livre */}
            <th className="px-1">
              <input type="search" value={draftQ} placeholder="Buscar descrição, favorecido, nº…"
                className={classeFiltro}
                onChange={(e) => setDraftQ(e.target.value)}
                onKeyDown={(e) => { if (e.key === 'Enter') aplicarBusca(); }}
                onBlur={aplicarBusca} />
            </th>
            {/* Obra: dropdown */}
            <th className="px-1">
              <select value={filtros.obra ?? ''} className={classeFiltro}
                onChange={(e) => aplicar({ obra: e.target.value || undefined })}>
                <option value="">Todas</option>
                <option value="adm">ADM</option>
                {obras.map((o) => <option key={o.id} value={o.id}>{o.codigo}</option>)}
              </select>
            </th>
            {/* Valor: faixa */}
            <th className="px-1">
              <div className="flex gap-0.5">
                <input type="text" inputMode="decimal" value={draftValorMin} placeholder="mín" className={classeFiltro}
                  onChange={(e) => setDraftValorMin(e.target.value)} onBlur={aplicarBusca}
                  onKeyDown={(e) => { if (e.key === 'Enter') aplicarBusca(); }} />
                <input type="text" inputMode="decimal" value={draftValorMax} placeholder="máx" className={classeFiltro}
                  onChange={(e) => setDraftValorMax(e.target.value)} onBlur={aplicarBusca}
                  onKeyDown={(e) => { if (e.key === 'Enter') aplicarBusca(); }} />
              </div>
            </th>
            {/* Situação: dropdown */}
            <th className="px-1">
              <select value={filtros.situacao ?? 'abertos'} className={classeFiltro}
                onChange={(e) => aplicar({ situacao: e.target.value })}>
                <option value="abertos">Em aberto</option>
                <option value="vencidos">Vencidos</option>
                <option value="liquidados">Pagos</option>
                <option value="cancelados">Cancelados</option>
                <option value="todos">Todos</option>
              </select>
            </th>
            <th className="px-1 text-right">
              {pending && <span className="text-[10px] text-concreto-400">filtrando…</span>}
            </th>
          </tr>
        </thead>
        <tbody>
          {grupos.map((g) => {
            if (g.kind === 'transf') return (
              <tr key={g.key} className="bg-sky-50/40">
                {pagaveis.length > 0 && <td />}
                <td className="whitespace-nowrap font-mono text-sm">{data(g.venc)}</td>
                <td><Link href="/suprimentos/estoque#transferencias" className="link">{g.material}</Link>
                  <div className="text-xs text-concreto-500">Transferência de material • {g.fluxo}</div></td>
                <td className="whitespace-nowrap text-xs">{g.obra}</td>
                <td className={`whitespace-nowrap text-right font-mono font-semibold ${g.recebeu ? 'text-atraso-700' : 'text-ok-700'}`}>{g.recebeu ? '−' : '+'}{reais(g.valor)}</td>
                <td className="whitespace-nowrap"><Selo cor="bg-sky-100 text-sky-800">{g.recebeu ? 'Custo recebido' : 'Custo enviado'}</Selo></td>
                <td />
              </tr>);
            if (g.kind === 'pag') return (
              <tr key={g.key}>
                {pagaveis.length > 0 && <td />}
                <td className="whitespace-nowrap font-mono text-sm">{data(g.venc)}</td>
                <td><Link href={`/dp/pagamentos/${g.pag}`} className="link font-semibold">{g.titulo}</Link>
                  <div className="text-xs text-concreto-500">{g.count} conta(s){g.quem ? ` • ${g.quem}` : ''}</div></td>
                <td className="whitespace-nowrap text-xs">{g.obra}</td>
                <td className="whitespace-nowrap text-right font-mono font-semibold text-atraso-700">−{reais(g.valor)}</td>
                <td className="whitespace-nowrap"><Selo cor={g.cor}>{g.rotulo}</Selo></td>
                <td />
              </tr>);
            const r = g.row;
            const marcada = sel.has(r.id);
            return (
              <tr key={g.key} className={marcada ? 'bg-sinal-50' : ''}>
                {pagaveis.length > 0 && <td>{r.pagavel && <input type="checkbox" checked={marcada} onChange={() => alterna(r.id)} aria-label={`Marcar ${r.descricao}`} />}</td>}
                {linhaFn(r, removerLancamento, removendo)}
              </tr>);
          })}
          <tr className="bg-concreto-50 font-semibold">
            <td colSpan={pagaveis.length > 0 ? 4 : 3}>Totais da lista</td>
            <td className="whitespace-nowrap text-right font-mono"><div className="text-ok-700">+{reais(totReceita)}</div><div className="text-atraso-700">−{reais(totDespesa)}</div></td>
            <td />
            <td />
          </tr>
        </tbody>
      </table></div>

      {marcadas.length > 0 && (
        <div className="sticky bottom-4 z-10 mt-4 rounded-lg border border-sinal-300 bg-superficie p-4 shadow-lg">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="text-sm">
              <b className="text-concreto-900">{marcadas.length} conta(s) marcada(s)</b> — total <b className="font-mono text-atraso-700">{reais(total)}</b>
              {semChave.length > 0 && <div className="mt-0.5 text-xs text-atencao-800">⚠ {semChave.length} sem chave Pix (não entram na planilha; abra a conta e informe o Pix).</div>}
            </div>
            <div className="flex flex-wrap gap-2">
              <button onClick={limpar} className="rounded-md border border-concreto-300 px-3 py-2 text-sm font-semibold text-concreto-700 hover:bg-concreto-50">Limpar</button>
              <button onClick={baixarC6} disabled={!comChave.length} className="rounded-md bg-concreto-800 px-3 py-2 text-sm font-semibold text-white disabled:opacity-50">⬇ Planilha C6 ({comChave.length})</button>
              <button onClick={() => setModo(modo === 'baixa' ? null : 'baixa')} className="rounded-md bg-sinal-500 px-3 py-2 text-sm font-semibold text-white hover:bg-sinal-600">Anexar comprovante e dar baixa</button>
            </div>
          </div>
          {modo === 'baixa' && (
            <div className="mt-4 border-t border-concreto-100 pt-4">
              <p className="mb-3 text-sm text-concreto-700">Depois de pagar no C6, informe a data e anexe o comprovante do lote. As {marcadas.length} conta(s) marcada(s) serão baixadas de uma vez.</p>
              <UploadArquivo pasta="fin/comprovantes" acao={darBaixaContas} exigirArquivo={false} rotuloBotao={`Dar baixa em ${marcadas.length} conta(s)`} aoConcluir={limpar}>
                <input type="hidden" name="ids" value={marcadas.map((r) => r.id).join(',')} />
                <div className="grid gap-3 sm:grid-cols-2">
                  <label className="block"><span className="mb-1 block text-sm font-semibold text-concreto-700">Data do pagamento</span>
                    <input type="date" name="data" value={dataPg} max={hojeISO()} onChange={(e) => setDataPg(e.target.value)} className="entrada" /></label>
                  <label className="block"><span className="mb-1 block text-sm font-semibold text-concreto-700">Forma</span>
                    <select name="forma" defaultValue="PIX" className="entrada"><option>PIX</option><option>Boleto</option><option>Transferência</option><option>Dinheiro</option></select></label>
                </div>
              </UploadArquivo>
            </div>)}
        </div>)}
    </>
  );
}
