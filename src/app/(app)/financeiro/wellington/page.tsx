import Link from 'next/link';
import { exigirPapel } from '@/lib/sessao';
import { Cabecalho, Cartao, Vazio } from '@/components/ui';
import { AbasFinanceiro } from '@/components/AbasFinanceiro';
import { BotaoImprimir } from '@/components/BotaoImprimir';
import { BaixarCSV } from '@/components/BaixarCSV';
import { CopiarTexto } from '@/components/CopiarTexto';
import { CATEGORIAS_FIN, codLanc, reais } from '@/lib/dominio';
import { data as fmtData, hojeISO, somarDias } from '@/lib/formato';

export const metadata = { title: 'Painel Wellington' };

type Filtro = { quando?: string; obra?: string };

const JANELAS: Record<string, { rotulo: string; sub: string; dias: number | null }> = {
  'tudo':     { rotulo: 'Tudo em aberto',    sub: 'vencidos e a vencer, sem limite de prazo', dias: null },
  'vencidos': { rotulo: 'Só os vencidos',    sub: 'contas que passaram da data',              dias: 0 },
  'hoje':     { rotulo: 'Vencidos + hoje',   sub: 'o que sai hoje',                           dias: 0 },
  '7':        { rotulo: 'Próximos 7 dias',   sub: 'vencidos + a vencer até 7 dias',           dias: 7 },
  '15':       { rotulo: 'Próximos 15 dias',  sub: 'vencidos + a vencer até 15 dias',          dias: 15 },
  '30':       { rotulo: 'Próximos 30 dias',  sub: 'vencidos + a vencer até 30 dias',          dias: 30 },
};

export default async function PainelWellington({ searchParams }: { searchParams: Promise<Filtro> }) {
  const sp = await searchParams;
  const { supabase } = await exigirPapel('admin', 'financeiro');
  const hoje = hojeISO();
  const quando = sp.quando && JANELAS[sp.quando] ? sp.quando : 'tudo';
  const janela = JANELAS[quando];

  const [{ data: lancs }, { data: obras }] = await Promise.all([
    supabase.from('lancamentos')
      .select('id, numero, tipo, categoria, descricao, favorecido, valor, vencimento, obra_id, fornecedores(nome), obras(codigo, nome), pagamentos(titulo)')
      .eq('status', 'aberto').eq('restrito', false).eq('tipo', 'despesa')
      .order('vencimento'),
    supabase.from('obras').select('id, codigo, nome').order('codigo'),
  ]);

  type L = {
    id: string; numero: number; categoria: string;
    descricao: string; favorecido: string | null; valor: number; vencimento: string;
    obra_id: string | null;
    fornecedores: { nome: string } | null;
    obras: { codigo: string; nome: string } | null;
    pagamentos: { titulo: string } | null;
  };
  const todos = (lancs ?? []).map((l) => ({
    ...l, valor: Number(l.valor),
    fornecedores: l.fornecedores as unknown as { nome: string } | null,
    obras: l.obras as unknown as { codigo: string; nome: string } | null,
    pagamentos: l.pagamentos as unknown as { titulo: string } | null,
  })) as L[];

  const noFiltro = (l: L) => {
    if (sp.obra === 'adm' && l.obra_id !== null) return false;
    if (sp.obra && sp.obra !== 'adm' && l.obra_id !== sp.obra) return false;
    if (janela.dias === null) return true;
    return l.vencimento <= somarDias(hoje, janela.dias);
  };
  const lista = todos.filter(noFiltro);

  const soma = (a: L[]) => a.reduce((s, l) => s + l.valor, 0);
  const d7 = somarDias(hoje, 7), d14 = somarDias(hoje, 14), d30 = somarDias(hoje, 30);
  const vencidos = lista.filter((l) => l.vencimento < hoje);
  const hj = lista.filter((l) => l.vencimento === hoje);
  const em7 = lista.filter((l) => l.vencimento > hoje && l.vencimento <= d7);
  const em8_14 = lista.filter((l) => l.vencimento > d7 && l.vencimento <= d14);
  const em15_30 = lista.filter((l) => l.vencimento > d14 && l.vencimento <= d30);
  const depois = lista.filter((l) => l.vencimento > d30);
  const total = soma(lista);
  const pct = (v: number) => total > 0 ? (v / total) * 100 : 0;

  // Por obra
  type Agg = { nome: string; total: number; qtd: number };
  const porObra = new Map<string, Agg>();
  for (const l of lista) {
    const k = l.obras?.codigo ?? 'ADM';
    const atual = porObra.get(k) ?? { nome: l.obras?.nome ?? 'Administração central', total: 0, qtd: 0 };
    atual.total += l.valor; atual.qtd += 1; porObra.set(k, atual);
  }
  const obrasOrd = [...porObra.entries()].sort((a, b) => b[1].total - a[1].total);
  const maxObra = Math.max(1, ...obrasOrd.map(([, a]) => a.total));

  // Por categoria
  const porCat = new Map<string, Agg>();
  for (const l of lista) {
    const k = CATEGORIAS_FIN[l.categoria] ?? l.categoria;
    const atual = porCat.get(k) ?? { nome: k, total: 0, qtd: 0 };
    atual.total += l.valor; atual.qtd += 1; porCat.set(k, atual);
  }
  const catsOrd = [...porCat.entries()].sort((a, b) => b[1].total - a[1].total);

  // Todos os compromissos, ordenados por vencimento (vencidos primeiro).
  // O "top10" fica só para destacar os maiores no cabeçalho.
  const porVencimento = [...lista].sort((a, b) => a.vencimento.localeCompare(b.vencimento) || b.valor - a.valor);
  const top10 = [...lista].sort((a, b) => b.valor - a.valor).slice(0, 10);
  const idsTop10 = new Set(top10.map((l) => l.id));
  const nomeFav = (l: L) => l.pagamentos?.titulo ?? l.fornecedores?.nome ?? l.favorecido ?? '—';

  // Timeline (próximos 6 blocos de 7 dias)
  type Semana = { ini: string; fim: string; rotulo: string; valor: number; qtd: number };
  const semanas: Semana[] = [];
  const vencidosSoma = soma(vencidos);
  if (vencidosSoma > 0) semanas.push({ ini: 'past', fim: hoje, rotulo: 'Vencidos', valor: vencidosSoma, qtd: vencidos.length });
  for (let i = 0; i < 5; i++) {
    const ini = somarDias(hoje, i * 7);
    const fim = somarDias(hoje, (i + 1) * 7 - 1);
    const dentro = lista.filter((l) => l.vencimento >= ini && l.vencimento <= fim);
    const rot = i === 0 ? 'Esta semana' : i === 1 ? 'Próxima semana' : `Semana ${i + 1}`;
    semanas.push({ ini, fim, rotulo: rot, valor: soma(dentro), qtd: dentro.length });
  }
  const depois5sem = lista.filter((l) => l.vencimento > somarDias(hoje, 35));
  if (depois5sem.length) semanas.push({ ini: somarDias(hoje, 36), fim: 'future', rotulo: 'Mais de 5 semanas', valor: soma(depois5sem), qtd: depois5sem.length });
  const maxSem = Math.max(1, ...semanas.map((s) => s.valor));

  // CSV
  const dias = (v: string) => {
    const a = new Date(v + 'T00:00:00Z'); const b = new Date(hoje + 'T00:00:00Z');
    return Math.round((a.getTime() - b.getTime()) / 86400000);
  };
  const prazo = (v: string) => { const d = dias(v); return d < 0 ? `vencido há ${-d}d` : d === 0 ? 'hoje' : `em ${d}d`; };
  const csv = lista.map((l) => [
    codLanc(l.numero), nomeFav(l), CATEGORIAS_FIN[l.categoria] ?? l.categoria, l.descricao,
    (l.obras?.codigo ?? 'ADM'), fmtData(l.vencimento), prazo(l.vencimento), l.valor,
  ]);

  const qp = (over: Partial<Filtro>) => {
    const q = new URLSearchParams();
    const atual: Filtro = { quando, obra: sp.obra };
    const merged: Partial<Filtro> = { ...atual, ...over };
    (Object.keys(merged) as (keyof Filtro)[]).forEach((k) => {
      const v = merged[k]; if (typeof v === 'string' && v.length > 0) q.set(k, v);
    });
    const s = q.toString();
    return s ? `/financeiro/wellington?${s}` : '/financeiro/wellington';
  };

  // Resumo copiável para enviar ao Wellington
  const resumo = `*Painel CAD — ${janela.rotulo}*\n`
    + `Total a transferir: *${reais(total)}* (${lista.length} título${lista.length === 1 ? '' : 's'})\n\n`
    + `Breakdown:\n`
    + `• Vencidos: ${reais(vencidosSoma)} (${vencidos.length})\n`
    + `• Hoje: ${reais(soma(hj))} (${hj.length})\n`
    + `• Próximos 7 dias: ${reais(soma(em7))} (${em7.length})\n`
    + `• 8-14 dias: ${reais(soma(em8_14))} (${em8_14.length})\n`
    + `• 15-30 dias: ${reais(soma(em15_30))} (${em15_30.length})\n\n`
    + `Por categoria:\n` + catsOrd.slice(0, 6).map(([c, v]) => `• ${c}: ${reais(v.total)}`).join('\n')
    + `\n\nPor obra:\n` + obrasOrd.slice(0, 6).map(([c, v]) => `• ${c === 'ADM' ? 'Administração' : c}: ${reais(v.total)}`).join('\n');

  // Paleta para pizza — cores neutras, hierárquicas
  const paleta = ['#1f2937', '#ea580c', '#0891b2', '#7c3aed', '#059669', '#d97706', '#be185d', '#475569', '#4338ca', '#475569'];

  // Pizza (SVG donut)
  const raio = 70, strokeW = 28, cx = 80, cy = 80;
  const circ = 2 * Math.PI * raio;
  let acumPizza = 0;
  const fatias = catsOrd.slice(0, 8).map(([nome, v], i) => {
    const p = v.total / total;
    const arco = p * circ;
    const offset = -(acumPizza * circ);
    acumPizza += p;
    return { nome, valor: v.total, qtd: v.qtd, cor: paleta[i % paleta.length], arco, offset, p };
  });
  const outrosCat = catsOrd.slice(8);
  if (outrosCat.length > 0) {
    const vOutros = outrosCat.reduce((s, [, a]) => s + a.total, 0);
    const p = vOutros / total;
    fatias.push({ nome: 'Outros', valor: vOutros, qtd: outrosCat.length, cor: '#94a3b8', arco: p * circ, offset: -(acumPizza * circ), p });
  }

  return (
    <>
      <Cabecalho titulo="Painel Wellington"
        sub="Visão executiva das obrigações da CAD. Para que o Wellington saiba quanto e por que transferir."
        acoes={<div className="flex flex-wrap gap-2">
          <a href={`/financeiro/wellington/excel?quando=${quando}${sp.obra ? `&obra=${sp.obra}` : ''}`}
            className="inline-flex items-center rounded-md bg-ok-600 px-3 py-2 text-sm font-semibold text-white hover:bg-ok-700">
            ⬇ Excel para o Wellington
          </a>
          <CopiarTexto texto={resumo} rotulo="Copiar resumo" />
          <BaixarCSV nome={`painel-wellington-${hoje}`}
            cabecalho={['Nº', 'Favorecido', 'Categoria', 'Descrição', 'Obra', 'Vencimento', 'Prazo', 'Valor']}
            linhas={csv} />
          <BotaoImprimir rotulo="Imprimir / PDF" />
        </div>} />
      <AbasFinanceiro atual="wellington" />

      {/* HERO — cores absolutas para funcionar em qualquer tema (claro/escuro/cad/petroleo) */}
      <section className="mb-6 overflow-hidden rounded-xl p-8 shadow-lg"
        style={{ background: 'linear-gradient(135deg, #0f172a 0%, #1e293b 100%)', color: '#f8fafc' }}>
        <div className="flex flex-wrap items-end justify-between gap-6">
          <div>
            <div className="text-[11px] font-semibold uppercase tracking-[0.2em]" style={{ color: '#94a3b8' }}>Total a transferir</div>
            <div className="mt-2 font-mono text-5xl font-extrabold tracking-tight sm:text-6xl lg:text-7xl" style={{ color: '#ffffff' }}>{reais(total)}</div>
            <div className="mt-3 text-sm" style={{ color: '#cbd5e1' }}>
              <b style={{ color: '#ffffff' }}>{janela.rotulo}</b> · {janela.sub} · <b style={{ color: '#ffffff' }}>{lista.length}</b> título{lista.length === 1 ? '' : 's'}
              {sp.obra && obras ? ` · ${sp.obra === 'adm' ? 'Administração central' : obras.find((o) => o.id === sp.obra)?.codigo}` : ''}
            </div>
          </div>
          <div className="text-right text-xs" style={{ color: '#94a3b8' }}>
            <div>Gerado em {fmtData(hoje)}</div>
            <div className="mt-1">Sistema: CAD · Gestão de Obras</div>
          </div>
        </div>
      </section>

      {/* INDICADORES RÁPIDOS (4 cards) */}
      <section className="mb-6 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {[
          { rotulo: 'Vencidos', valor: vencidosSoma, qtd: vencidos.length, cor: 'text-atraso-700', borda: 'border-atraso-500', ponto: 'bg-atraso-500' },
          { rotulo: 'Vence hoje', valor: soma(hj), qtd: hj.length, cor: 'text-atencao-800', borda: 'border-atencao-500', ponto: 'bg-atencao-500' },
          { rotulo: 'Próximos 7 dias', valor: soma(em7), qtd: em7.length, cor: 'text-sinal-700', borda: 'border-sinal-500', ponto: 'bg-sinal-500' },
          { rotulo: 'Entre 8 e 30 dias', valor: soma(em8_14) + soma(em15_30), qtd: em8_14.length + em15_30.length, cor: 'text-concreto-800', borda: 'border-concreto-400', ponto: 'bg-concreto-500' },
        ].map((k) => (
          <div key={k.rotulo} className={`rounded-lg border-l-4 ${k.borda} bg-superficie p-4 shadow-cartao`}>
            <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-concreto-500">
              <span className={`h-2 w-2 rounded-full ${k.ponto}`} />{k.rotulo}
            </div>
            <div className={`mt-2 font-mono text-2xl font-extrabold ${k.cor}`}>{reais(k.valor)}</div>
            <div className="mt-1 text-xs text-concreto-500">{k.qtd} título{k.qtd === 1 ? '' : 's'} · {pct(k.valor).toFixed(1).replace('.', ',')}% do total</div>
          </div>))}
      </section>

      {/* Filtros */}
      <div className="nao-imprimir mb-6 flex flex-wrap items-center gap-2 text-sm">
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

      {total === 0 ? <Vazio>Nenhuma obrigação nesta janela.</Vazio> : (<>
        {/* PIZZA POR CATEGORIA + BARRAS POR OBRA */}
        <div className="mb-6 grid gap-5 lg:grid-cols-2">
          <Cartao titulo="Para onde vai o dinheiro (por categoria)">
            {fatias.length === 0 ? <Vazio>Sem dados.</Vazio> : (
              <div className="flex flex-wrap items-center gap-6">
                <svg viewBox="0 0 160 160" width="160" height="160" className="shrink-0">
                  <circle cx={cx} cy={cy} r={raio} fill="none" stroke="rgb(var(--concreto-100))" strokeWidth={strokeW} />
                  {fatias.map((f, i) => (
                    <circle key={i} cx={cx} cy={cy} r={raio} fill="none"
                      stroke={f.cor} strokeWidth={strokeW}
                      strokeDasharray={`${f.arco} ${circ - f.arco}`}
                      strokeDashoffset={f.offset}
                      transform={`rotate(-90 ${cx} ${cy})`} />))}
                  <text x={cx} y={cy - 6} textAnchor="middle" fontSize="11" fill="rgb(var(--concreto-500))">Total</text>
                  <text x={cx} y={cy + 10} textAnchor="middle" fontSize="13" fontWeight="700" fill="rgb(var(--concreto-900))">{reais(total).replace('R$', '').trim()}</text>
                </svg>
                <ul className="min-w-0 flex-1 space-y-1.5 text-sm">
                  {fatias.map((f) => (
                    <li key={f.nome} className="flex items-center gap-2">
                      <span className="h-3 w-3 shrink-0 rounded-sm" style={{ background: f.cor }} />
                      <span className="min-w-0 flex-1 truncate">{f.nome}</span>
                      <span className="shrink-0 text-xs text-concreto-500">{(f.p * 100).toFixed(1).replace('.', ',')}%</span>
                      <span className="w-24 shrink-0 text-right font-mono">{reais(f.valor)}</span>
                    </li>))}
                </ul>
              </div>)}
          </Cartao>

          <Cartao titulo="Por obra (centro de custo)">
            {obrasOrd.length === 0 ? <Vazio>Sem dados.</Vazio> : (
              <div className="space-y-3">
                {obrasOrd.map(([codigo, agg]) => (
                  <div key={codigo}>
                    <div className="flex items-baseline justify-between text-sm">
                      <div className="min-w-0 pr-2"><b>{codigo === 'ADM' ? 'Administração central' : codigo}</b>{codigo !== 'ADM' && <span className="text-xs text-concreto-500"> — {agg.nome}</span>}</div>
                      <div className="shrink-0 font-mono"><b>{reais(agg.total)}</b> <span className="text-xs text-concreto-500">({agg.qtd})</span></div>
                    </div>
                    <div className="mt-1 h-2 rounded bg-concreto-100"><div className="h-2 rounded bg-concreto-800" style={{ width: `${(agg.total / maxObra) * 100}%` }} /></div>
                  </div>))}
              </div>)}
          </Cartao>
        </div>

        {/* TIMELINE SEMANAL */}
        <Cartao titulo="Quando vai pagar (por semana)" className="mb-6">
          <div className="flex items-end gap-2 overflow-x-auto pb-1">
            {semanas.map((s) => {
              const h = s.valor > 0 ? Math.max(8, (s.valor / maxSem) * 160) : 4;
              const corBarra = s.rotulo === 'Vencidos' ? 'bg-atraso-500' : s.rotulo === 'Esta semana' ? 'bg-atencao-500' : s.rotulo === 'Próxima semana' ? 'bg-sinal-500' : 'bg-concreto-500';
              return (
                <div key={s.rotulo} className="min-w-[90px] flex-1 text-center">
                  <div className="font-mono text-xs text-concreto-500">{reais(s.valor)}</div>
                  <div className="mx-auto mt-1 w-full max-w-[80px] rounded-t" style={{ height: `${h}px` }}>
                    <div className={`${corBarra} h-full rounded-t`} />
                  </div>
                  <div className="mt-1 border-t border-concreto-200 pt-1 text-xs font-semibold text-concreto-700">{s.rotulo}</div>
                  <div className="text-[11px] text-concreto-500">{s.qtd} título(s)</div>
                </div>);
            })}
          </div>
        </Cartao>

        {/* LISTA COMPLETA */}
        <Cartao titulo={`Todos os compromissos (${lista.length} título${lista.length === 1 ? '' : 's'}, em ordem de vencimento)`}>
          <div className="overflow-x-auto"><table className="tabela whitespace-nowrap text-sm">
            <thead><tr>
              <th>Vencimento</th><th>Descrição</th><th>Favorecido</th><th>Obra</th><th className="text-right">Valor</th>
            </tr></thead>
            <tbody>
              {porVencimento.map((l) => {
                const d = dias(l.vencimento);
                const corPrazo = d < 0 ? 'text-atraso-700' : d === 0 ? 'text-atencao-800' : d <= 7 ? 'text-sinal-700' : 'text-concreto-600';
                const ehTop = idsTop10.has(l.id);
                return (
                  <tr key={l.id} className={ehTop ? 'bg-concreto-50/60' : ''}>
                    <td className="text-xs"><div className="font-mono">{fmtData(l.vencimento)}</div><div className={`text-[11px] font-semibold ${corPrazo}`}>{prazo(l.vencimento)}</div></td>
                    <td>
                      <Link className="link font-semibold" href={`/financeiro/lancamentos/${l.id}`}>{l.descricao}</Link>
                      {ehTop && <span className="ml-2 rounded bg-concreto-900 px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wider text-white">TOP 10</span>}
                      <div className="text-xs text-concreto-500">{codLanc(l.numero)} · {CATEGORIAS_FIN[l.categoria] ?? l.categoria}</div>
                    </td>
                    <td className="text-xs">{nomeFav(l)}</td>
                    <td className="text-xs">{l.obras?.codigo ?? 'ADM'}</td>
                    <td className="text-right font-mono font-semibold">{reais(l.valor)}</td>
                  </tr>);
              })}
              <tr className="bg-concreto-900 font-semibold text-white">
                <td colSpan={4} className="uppercase tracking-wider text-xs">Total</td>
                <td className="text-right font-mono text-base">{reais(total)}</td>
              </tr>
            </tbody>
          </table></div>
        </Cartao>
      </>)}
    </>
  );
}
