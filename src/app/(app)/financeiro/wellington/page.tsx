import Link from 'next/link';
import { exigirPapel } from '@/lib/sessao';
import { Cabecalho, Cartao, Selo, Vazio } from '@/components/ui';
import { AbasFinanceiro } from '@/components/AbasFinanceiro';
import { BotaoImprimir } from '@/components/BotaoImprimir';
import { BaixarCSV } from '@/components/BaixarCSV';
import { CopiarTexto } from '@/components/CopiarTexto';
import { CATEGORIAS_FIN, codLanc, reais } from '@/lib/dominio';
import { data, hojeISO, somarDias } from '@/lib/formato';

export const metadata = { title: 'Painel Wellington' };

type Filtro = { quando?: string; obra?: string };

const JANELAS: Record<string, { rotulo: string; sub: string; dias: number | null }> = {
  'tudo':     { rotulo: 'Tudo em aberto',    sub: 'vencidos e a vencer', dias: null },
  'vencidos': { rotulo: 'Só os vencidos',    sub: 'passaram da data',    dias: 0 },
  'hoje':     { rotulo: 'Vencidos + hoje',   sub: 'o que sai hoje',      dias: 0 },
  '7':        { rotulo: 'Próximos 7 dias',   sub: 'incluindo vencidos',  dias: 7 },
  '15':       { rotulo: 'Próximos 15 dias',  sub: 'incluindo vencidos',  dias: 15 },
  '30':       { rotulo: 'Próximos 30 dias',  sub: 'incluindo vencidos',  dias: 30 },
};

export default async function PainelWellington({ searchParams }: { searchParams: Promise<Filtro> }) {
  const sp = await searchParams;
  const { supabase } = await exigirPapel('admin', 'financeiro');
  const hoje = hojeISO();
  const quando = sp.quando && JANELAS[sp.quando] ? sp.quando : 'tudo';
  const janela = JANELAS[quando];

  const [{ data: lancs }, { data: obras }] = await Promise.all([
    supabase.from('lancamentos')
      .select('id, numero, tipo, categoria, descricao, favorecido, valor, vencimento, origem, pix, obra_id, fornecedores(nome, pix), obras(codigo, nome), pagamentos(titulo)')
      .eq('status', 'aberto')
      .eq('restrito', false)
      .eq('tipo', 'despesa')
      .order('vencimento'),
    supabase.from('obras').select('id, codigo, nome').order('codigo'),
  ]);

  type L = {
    id: string; numero: number; categoria: string;
    descricao: string; favorecido: string | null; valor: number; vencimento: string;
    origem: string; pix: string | null; obra_id: string | null;
    fornecedores: { nome: string; pix: string | null } | null;
    obras: { codigo: string; nome: string } | null;
    pagamentos: { titulo: string } | null;
  };

  const todos = (lancs ?? []).map((l) => ({
    ...l, valor: Number(l.valor),
    fornecedores: l.fornecedores as unknown as { nome: string; pix: string | null } | null,
    obras: l.obras as unknown as { codigo: string; nome: string } | null,
    pagamentos: l.pagamentos as unknown as { titulo: string } | null,
  })) as L[];

  const noFiltro = (l: L) => {
    if (sp.obra === 'adm' && l.obra_id !== null) return false;
    if (sp.obra && sp.obra !== 'adm' && l.obra_id !== sp.obra) return false;
    if (janela.dias === null) return true;
    const limite = somarDias(hoje, janela.dias);
    return l.vencimento <= limite;
  };

  const lista = todos.filter(noFiltro);

  // Breakdown
  const soma = (a: L[]) => a.reduce((s, l) => s + l.valor, 0);
  const d7 = somarDias(hoje, 7);
  const vencidos = lista.filter((l) => l.vencimento < hoje);
  const hj = lista.filter((l) => l.vencimento === hoje);
  const em7 = lista.filter((l) => l.vencimento > hoje && l.vencimento <= d7);
  const depois = lista.filter((l) => l.vencimento > d7);
  const total = soma(lista);

  // Agrupar por favorecido (quem recebe o Pix)
  type Favorecido = {
    chave: string;
    nome: string;
    pix: string | null;
    lancamentos: L[];
    total: number;
    maisAntigo: string; // vencimento mais antigo (vencidos primeiro)
  };
  const chaveFav = (l: L) => (
    l.pagamentos?.titulo
    ?? l.fornecedores?.nome
    ?? l.favorecido
    ?? 'Sem favorecido'
  );
  const pixDe = (l: L) => l.pix ?? l.fornecedores?.pix ?? null;

  const grupos = new Map<string, Favorecido>();
  for (const l of lista) {
    const k = chaveFav(l);
    if (!grupos.has(k)) grupos.set(k, { chave: k, nome: k, pix: pixDe(l), lancamentos: [], total: 0, maisAntigo: l.vencimento });
    const g = grupos.get(k)!;
    g.lancamentos.push(l);
    g.total += l.valor;
    if (!g.pix && pixDe(l)) g.pix = pixDe(l);
    if (l.vencimento < g.maisAntigo) g.maisAntigo = l.vencimento;
  }
  // Ordem: vencidos primeiro; dentro disso, maior valor primeiro
  const favorecidos = [...grupos.values()].sort((a, b) => {
    const va = a.maisAntigo < hoje ? 0 : 1;
    const vb = b.maisAntigo < hoje ? 0 : 1;
    if (va !== vb) return va - vb;
    if (a.maisAntigo !== b.maisAntigo) return a.maisAntigo < b.maisAntigo ? -1 : 1;
    return b.total - a.total;
  });
  // Ordena lançamentos dentro de cada favorecido (vencimento ascendente, mais velhos primeiro)
  favorecidos.forEach((f) => f.lancamentos.sort((a, b) => a.vencimento.localeCompare(b.vencimento)));

  const semChave = favorecidos.filter((f) => !f.pix);

  const dias = (v: string) => {
    const a = new Date(v + 'T00:00:00Z'); const b = new Date(hoje + 'T00:00:00Z');
    return Math.round((a.getTime() - b.getTime()) / 86400000);
  };
  const prazoTxt = (v: string) => {
    const d = dias(v);
    if (d < 0) return `vencido há ${-d} dia${-d === 1 ? '' : 's'}`;
    if (d === 0) return 'vence hoje';
    return `vence em ${d} dia${d === 1 ? '' : 's'}`;
  };
  const prazoCor = (v: string) => {
    const d = dias(v);
    if (d < 0) return 'bg-atraso-100 text-atraso-800';
    if (d === 0) return 'bg-atencao-100 text-atencao-800';
    if (d <= 7) return 'bg-sinal-100 text-sinal-800';
    return 'bg-concreto-100 text-concreto-700';
  };

  // Barra de proporção (vencidos / hoje / 7 / depois)
  const pct = (v: number) => total > 0 ? (v / total) * 100 : 0;

  // CSV
  const csv = lista.map((l) => [
    codLanc(l.numero), chaveFav(l), pixDe(l) ?? '',
    CATEGORIAS_FIN[l.categoria] ?? l.categoria, l.descricao,
    (l.obras?.codigo ?? 'ADM'), data(l.vencimento), prazoTxt(l.vencimento), l.valor,
  ]);

  const qp = (over: Partial<Filtro>) => {
    const q = new URLSearchParams();
    const atual: Filtro = { quando, obra: sp.obra };
    const merged: Partial<Filtro> = { ...atual, ...over };
    (Object.keys(merged) as (keyof Filtro)[]).forEach((k) => {
      const v = merged[k];
      if (typeof v === 'string' && v.length > 0) q.set(k, v);
    });
    const s = q.toString();
    return s ? `/financeiro/wellington?${s}` : '/financeiro/wellington';
  };

  // Resumo copiável para WhatsApp
  const resumoWhatsapp = `*Painel Wellington — ${janela.rotulo}*\n`
    + `Total a pagar: *${reais(total)}* (${lista.length} título${lista.length === 1 ? '' : 's'}, ${favorecidos.length} favorecido${favorecidos.length === 1 ? '' : 's'})\n`
    + (vencidos.length ? `• Vencidos: ${reais(soma(vencidos))} (${vencidos.length})\n` : '')
    + (hj.length ? `• Hoje: ${reais(soma(hj))} (${hj.length})\n` : '')
    + (em7.length ? `• Próximos 7 dias: ${reais(soma(em7))} (${em7.length})\n` : '')
    + `\n` + favorecidos.map((f) => (
      `${f.nome} — ${reais(f.total)}${f.pix ? `\nPix: ${f.pix}` : ''}\n`
      + f.lancamentos.map((l) => `  • ${data(l.vencimento)} ${l.descricao} ${reais(l.valor)}`).join('\n')
    )).join('\n\n');

  return (
    <>
      <Cabecalho titulo="Painel Wellington"
        sub="Pagamentos de responsabilidade da CAD, organizados por favorecido para o Wellington executar via Pix."
        acoes={<div className="flex gap-2">
          <CopiarTexto texto={resumoWhatsapp} rotulo="Copiar resumo" />
          <BaixarCSV nome={`painel-wellington-${hoje}`}
            cabecalho={['Nº', 'Favorecido', 'Chave Pix', 'Categoria', 'Descrição', 'Obra', 'Vencimento', 'Prazo', 'Valor']}
            linhas={csv} />
          <BotaoImprimir rotulo="Imprimir / PDF" />
        </div>} />
      <AbasFinanceiro atual="wellington" />

      {/* HERO: total gigante + breakdown */}
      <section className="mb-6 rounded-xl border-2 border-concreto-800 bg-superficie p-6 shadow-cartao">
        <div className="flex flex-wrap items-end justify-between gap-6">
          <div>
            <div className="text-xs font-semibold uppercase tracking-widest text-concreto-500">Total a pagar — {janela.rotulo}</div>
            <div className="mt-1 font-mono text-5xl font-extrabold tracking-tight text-concreto-900 sm:text-6xl">{reais(total)}</div>
            <div className="mt-2 text-sm text-concreto-600">
              <b>{lista.length}</b> título{lista.length === 1 ? '' : 's'} · <b>{favorecidos.length}</b> favorecido{favorecidos.length === 1 ? '' : 's'}
              {sp.obra && obras ? ` · filtrado por ${sp.obra === 'adm' ? 'Administração central' : obras.find((o) => o.id === sp.obra)?.codigo}` : ''}
            </div>
          </div>
          <div className="min-w-[280px] flex-1 space-y-2 text-sm">
            {total > 0 && (<>
              <div>
                <div className="flex justify-between font-semibold"><span className="text-atraso-700">● Vencidos</span><span className="font-mono">{reais(soma(vencidos))} <span className="text-xs text-concreto-500">({vencidos.length})</span></span></div>
                <div className="mt-0.5 h-2 rounded bg-concreto-100"><div className="h-2 rounded bg-atraso-500" style={{ width: `${pct(soma(vencidos))}%` }} /></div>
              </div>
              <div>
                <div className="flex justify-between font-semibold"><span className="text-atencao-800">● Vence hoje</span><span className="font-mono">{reais(soma(hj))} <span className="text-xs text-concreto-500">({hj.length})</span></span></div>
                <div className="mt-0.5 h-2 rounded bg-concreto-100"><div className="h-2 rounded bg-atencao-500" style={{ width: `${pct(soma(hj))}%` }} /></div>
              </div>
              <div>
                <div className="flex justify-between font-semibold"><span className="text-sinal-700">● Próximos 7 dias</span><span className="font-mono">{reais(soma(em7))} <span className="text-xs text-concreto-500">({em7.length})</span></span></div>
                <div className="mt-0.5 h-2 rounded bg-concreto-100"><div className="h-2 rounded bg-sinal-500" style={{ width: `${pct(soma(em7))}%` }} /></div>
              </div>
              {depois.length > 0 && (<div>
                <div className="flex justify-between font-semibold"><span className="text-concreto-700">● Depois de 7 dias</span><span className="font-mono">{reais(soma(depois))} <span className="text-xs text-concreto-500">({depois.length})</span></span></div>
                <div className="mt-0.5 h-2 rounded bg-concreto-100"><div className="h-2 rounded bg-concreto-400" style={{ width: `${pct(soma(depois))}%` }} /></div>
              </div>)}
            </>)}
          </div>
        </div>
        {semChave.length > 0 && (
          <div className="nao-imprimir mt-4 rounded-md border border-atencao-300 bg-atencao-50 px-4 py-2 text-sm text-atencao-900">
            ⚠ <b>{semChave.length} favorecido{semChave.length === 1 ? '' : 's'} sem chave Pix</b> cadastrada: {semChave.slice(0, 5).map((f) => f.nome).join(', ')}{semChave.length > 5 ? '…' : ''}. Abra o lançamento e informe a chave para o Wellington conseguir pagar.
          </div>)}
      </section>

      {/* Filtros */}
      <div className="nao-imprimir mb-5 flex flex-wrap items-center gap-2 text-sm">
        <span className="self-center font-semibold text-concreto-600">Mostrar:</span>
        {Object.entries(JANELAS).map(([k, j]) => (
          <Link key={k} href={qp({ quando: k })}
            className={`rounded-full border px-3 py-1.5 font-semibold transition ${quando === k ? 'border-concreto-900 bg-concreto-900 text-white shadow-sm' : 'border-concreto-300 bg-superficie text-concreto-700 hover:border-concreto-500'}`}>
            {j.rotulo}</Link>))}
        <span className="self-center text-concreto-300">|</span>
        <form className="flex items-center gap-1">
          <input type="hidden" name="quando" value={quando} />
          <select name="obra" defaultValue={sp.obra ?? ''} className="entrada w-auto py-1.5">
            <option value="">Todas as obras</option>
            <option value="adm">Administração central</option>
            {obras?.map((o) => <option key={o.id} value={o.id}>{o.codigo} — {o.nome}</option>)}
          </select>
          <button className="rounded-md border border-concreto-300 bg-superficie px-2 py-1.5 font-semibold">ir</button>
        </form>
      </div>

      {/* Lista de favorecidos */}
      {favorecidos.length === 0
        ? <Vazio>Nada a pagar nesta janela.</Vazio>
        : (
          <div className="space-y-4">
            {favorecidos.map((f, i) => {
              const temVencido = f.lancamentos.some((l) => l.vencimento < hoje);
              return (
                <article key={f.chave} className={`rounded-xl border bg-superficie shadow-cartao ${temVencido ? 'border-atraso-300' : 'border-concreto-200'}`}>
                  {/* Cabeçalho do favorecido */}
                  <header className="flex flex-wrap items-start justify-between gap-4 border-b border-concreto-100 px-5 py-4">
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-3">
                        <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-concreto-100 text-sm font-bold text-concreto-700">{String(i + 1).padStart(2, '0')}</div>
                        <div className="min-w-0">
                          <h3 className="truncate text-lg font-bold text-concreto-900">{f.nome}</h3>
                          <div className="text-xs text-concreto-500">{f.lancamentos.length} título{f.lancamentos.length === 1 ? '' : 's'}{temVencido && <> · <span className="font-semibold text-atraso-700">com vencidos</span></>}</div>
                        </div>
                      </div>
                      {f.pix ? (
                        <div className="mt-3 flex flex-wrap items-center gap-2 nao-imprimir">
                          <span className="text-xs font-semibold uppercase tracking-wide text-concreto-500">Pix</span>
                          <code className="truncate rounded bg-concreto-100 px-2 py-1 font-mono text-sm text-concreto-900">{f.pix}</code>
                          <CopiarTexto texto={f.pix} rotulo="Copiar" />
                        </div>
                      ) : (
                        <div className="mt-3 text-xs font-semibold text-atencao-800 nao-imprimir">⚠ Sem chave Pix — abra um lançamento e informe.</div>
                      )}
                      {f.pix && <div className="so-imprimir mt-2 hidden text-xs text-concreto-600">Pix: <span className="font-mono">{f.pix}</span></div>}
                    </div>
                    <div className="text-right">
                      <div className="text-[11px] font-semibold uppercase tracking-widest text-concreto-500">A pagar</div>
                      <div className="font-mono text-2xl font-extrabold text-atraso-700">{reais(f.total)}</div>
                    </div>
                  </header>

                  {/* Lançamentos */}
                  <ul className="divide-y divide-concreto-100">
                    {f.lancamentos.map((l) => (
                      <li key={l.id} className="flex flex-wrap items-center gap-3 px-5 py-3 text-sm">
                        <div className="w-28 shrink-0">
                          <div className="font-mono text-sm">{data(l.vencimento)}</div>
                          <Selo cor={prazoCor(l.vencimento)}>{prazoTxt(l.vencimento)}</Selo>
                        </div>
                        <div className="min-w-0 flex-1">
                          <Link href={`/financeiro/lancamentos/${l.id}`} className="link font-semibold">{l.descricao}</Link>
                          <div className="text-xs text-concreto-500">{codLanc(l.numero)} · {CATEGORIAS_FIN[l.categoria] ?? l.categoria} · {l.obras?.codigo ?? 'ADM'}</div>
                        </div>
                        <div className="shrink-0 text-right font-mono font-semibold text-concreto-900">{reais(l.valor)}</div>
                      </li>))}
                  </ul>
                </article>);
            })}
          </div>)}
    </>
  );
}
