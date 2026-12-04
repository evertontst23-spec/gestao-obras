import Link from 'next/link';
import { exigirPapel } from '@/lib/sessao';
import { Cabecalho, Cartao, Indicador, Selo, Vazio } from '@/components/ui';
import { AbasFinanceiro } from '@/components/AbasFinanceiro';
import { BotaoImprimir } from '@/components/BotaoImprimir';
import { BaixarCSV } from '@/components/BaixarCSV';
import { CATEGORIAS_FIN, codLanc, reais } from '@/lib/dominio';
import { data, hojeISO, somarDias } from '@/lib/formato';

export const metadata = { title: 'Painel Wellington' };

type Filtro = { quando?: string; obra?: string; tipo?: string };

const JANELAS: Record<string, { rotulo: string; sub: string; dias: number | null; inclui_vencidos: boolean }> = {
  'tudo':       { rotulo: 'Vencidos + a vencer',   sub: 'tudo o que ainda não foi pago', dias: null, inclui_vencidos: true },
  'vencidos':   { rotulo: 'Só os vencidos',        sub: 'passaram da data e não foram pagos', dias: 0, inclui_vencidos: true },
  'hoje':       { rotulo: 'Vencidos + vence hoje', sub: 'o que precisa sair hoje',       dias: 0, inclui_vencidos: true },
  '7':          { rotulo: 'Até 7 dias',            sub: 'vencidos + próximos 7 dias',    dias: 7, inclui_vencidos: true },
  '15':         { rotulo: 'Até 15 dias',           sub: 'vencidos + próximos 15 dias',   dias: 15, inclui_vencidos: true },
  '30':         { rotulo: 'Até 30 dias',           sub: 'vencidos + próximos 30 dias',   dias: 30, inclui_vencidos: true },
};

export default async function PainelWellington({ searchParams }: { searchParams: Promise<Filtro> }) {
  const sp = await searchParams;
  const { supabase } = await exigirPapel('admin', 'financeiro');
  const hoje = hojeISO();

  const quando = sp.quando && JANELAS[sp.quando] ? sp.quando : 'tudo';
  const janela = JANELAS[quando];
  const tipoF = sp.tipo === 'receita' || sp.tipo === 'despesa' ? sp.tipo : null;

  const [{ data: lancs }, { data: obras }] = await Promise.all([
    supabase.from('lancamentos')
      .select('id, numero, tipo, categoria, descricao, favorecido, valor, vencimento, origem, pix, obra_id, fornecedores(nome, pix), obras(codigo, nome), pagamentos(titulo)')
      .eq('status', 'aberto')
      .eq('restrito', false)
      .order('vencimento'),
    supabase.from('obras').select('id, codigo, nome').order('codigo'),
  ]);

  type L = {
    id: string; numero: number; tipo: 'receita' | 'despesa'; categoria: string;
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
    if (tipoF && l.tipo !== tipoF) return false;
    if (sp.obra === 'adm' && l.obra_id !== null) return false;
    if (sp.obra && sp.obra !== 'adm' && l.obra_id !== sp.obra) return false;
    if (janela.dias === null) return true;
    const limite = somarDias(hoje, janela.dias);
    if (janela.inclui_vencidos) return l.vencimento <= limite;
    return l.vencimento >= hoje && l.vencimento <= limite;
  };
  const lista = todos.filter(noFiltro);

  // Indicadores (sempre do total de títulos em aberto; não respeita o filtro)
  const despesas = todos.filter((l) => l.tipo === 'despesa');
  const receitas = todos.filter((l) => l.tipo === 'receita');
  const soma = (a: L[]) => a.reduce((s, l) => s + l.valor, 0);
  const d7 = somarDias(hoje, 7), d15 = somarDias(hoje, 15), d30 = somarDias(hoje, 30);
  const venc = despesas.filter((l) => l.vencimento < hoje);
  const hj = despesas.filter((l) => l.vencimento === hoje);
  const em7 = despesas.filter((l) => l.vencimento >= hoje && l.vencimento <= d7);
  const em15 = despesas.filter((l) => l.vencimento >= hoje && l.vencimento <= d15);
  const em30 = despesas.filter((l) => l.vencimento >= hoje && l.vencimento <= d30);
  const aReceber = receitas;

  // Agrupa por "quando" (Vencido / Vence hoje / Esta semana / Próximas semanas / Este mês / Depois)
  type Grupo = { chave: string; rotulo: string; cor: string; lancs: L[] };
  const grupos: Record<string, Grupo> = {
    vencido:  { chave: 'vencido',  rotulo: 'Vencidos',             cor: 'bg-atraso-100 text-atraso-800', lancs: [] },
    hoje:     { chave: 'hoje',     rotulo: 'Vence hoje',            cor: 'bg-atencao-100 text-atencao-800', lancs: [] },
    semana:   { chave: 'semana',   rotulo: 'Até 7 dias',            cor: 'bg-sinal-100 text-sinal-800', lancs: [] },
    quinzena: { chave: 'quinzena', rotulo: 'Entre 8 e 15 dias',     cor: 'bg-concreto-100 text-concreto-800', lancs: [] },
    mes:      { chave: 'mes',      rotulo: 'Entre 16 e 30 dias',    cor: 'bg-concreto-100 text-concreto-700', lancs: [] },
    depois:   { chave: 'depois',   rotulo: 'Daqui a mais de 30 dias', cor: 'bg-concreto-50 text-concreto-600', lancs: [] },
  };
  for (const l of lista) {
    if (l.tipo === 'receita') continue;
    if (l.vencimento < hoje) grupos.vencido.lancs.push(l);
    else if (l.vencimento === hoje) grupos.hoje.lancs.push(l);
    else if (l.vencimento <= d7) grupos.semana.lancs.push(l);
    else if (l.vencimento <= d15) grupos.quinzena.lancs.push(l);
    else if (l.vencimento <= d30) grupos.mes.lancs.push(l);
    else grupos.depois.lancs.push(l);
  }
  const listaRec = lista.filter((l) => l.tipo === 'receita');

  // Totais por obra (dentro do filtro)
  const porObra = new Map<string, { codigo: string; nome: string; total: number; qtd: number }>();
  for (const l of lista.filter((x) => x.tipo === 'despesa')) {
    const k = l.obras ? l.obras.codigo : 'ADM';
    const atual = porObra.get(k) ?? { codigo: k, nome: l.obras?.nome ?? 'Administração central', total: 0, qtd: 0 };
    atual.total += l.valor; atual.qtd += 1;
    porObra.set(k, atual);
  }
  // Totais por categoria (dentro do filtro)
  const porCat = new Map<string, { total: number; qtd: number }>();
  for (const l of lista.filter((x) => x.tipo === 'despesa')) {
    const k = CATEGORIAS_FIN[l.categoria] ?? l.categoria;
    const atual = porCat.get(k) ?? { total: 0, qtd: 0 };
    atual.total += l.valor; atual.qtd += 1;
    porCat.set(k, atual);
  }

  const nomeFav = (l: L) => l.pagamentos?.titulo ?? l.fornecedores?.nome ?? l.favorecido ?? '—';
  const pixDe = (l: L) => l.pix ?? l.fornecedores?.pix ?? '';
  const dias = (v: string) => {
    const a = new Date(v + 'T00:00:00Z'); const b = new Date(hoje + 'T00:00:00Z');
    return Math.round((a.getTime() - b.getTime()) / 86400000);
  };

  const totalDespesa = lista.filter((l) => l.tipo === 'despesa').reduce((s, l) => s + l.valor, 0);
  const totalReceita = lista.filter((l) => l.tipo === 'receita').reduce((s, l) => s + l.valor, 0);

  // CSV
  const csv = lista.map((l) => [
    codLanc(l.numero), l.tipo === 'despesa' ? 'A pagar' : 'A receber',
    CATEGORIAS_FIN[l.categoria] ?? l.categoria, l.descricao,
    (l.obras?.codigo ?? 'ADM'), nomeFav(l), data(l.vencimento),
    l.vencimento < hoje ? `Vencido há ${-dias(l.vencimento)} dia(s)` : (dias(l.vencimento) === 0 ? 'Vence hoje' : `Em ${dias(l.vencimento)} dia(s)`),
    l.valor, pixDe(l),
  ]);

  const qp = (over: Partial<Filtro>) => {
    const q = new URLSearchParams();
    const atual: Filtro = { quando, obra: sp.obra, tipo: sp.tipo };
    const merged: Partial<Filtro> = { ...atual, ...over };
    (Object.keys(merged) as (keyof Filtro)[]).forEach((k) => {
      const v = merged[k];
      if (typeof v === 'string' && v.length > 0) q.set(k, v);
    });
    const s = q.toString();
    return s ? `/financeiro/wellington?${s}` : '/financeiro/wellington';
  };

  return (
    <>
      <Cabecalho titulo="Painel Wellington"
        sub="Visão objetiva do que precisa ser pago. Vencidos, hoje, próximos dias — com Pix e valor, filtrável por obra."
        acoes={<div className="flex gap-2"><BaixarCSV nome={`painel-wellington-${hoje}`}
          cabecalho={['Nº', 'Tipo', 'Categoria', 'Descrição', 'Obra', 'Favorecido', 'Vencimento', 'Prazo', 'Valor', 'Pix']}
          linhas={csv} /><BotaoImprimir rotulo="Imprimir / PDF" /></div>} />
      <AbasFinanceiro atual="wellington" />

      {/* Indicadores (sempre do total em aberto, não respeita filtro) */}
      <div className="mb-5 grid grid-cols-2 gap-3 md:grid-cols-5">
        <Indicador rotulo="Vencidos a pagar" valor={reais(soma(venc))} tom={venc.length ? 'atraso' : 'neutro'}
          detalhe={`${venc.length} título(s)`} href={qp({ quando: 'vencidos' })} />
        <Indicador rotulo="Vence hoje" valor={reais(soma(hj))} tom={hj.length ? 'atencao' : 'neutro'}
          detalhe={`${hj.length} título(s)`} href={qp({ quando: 'hoje' })} />
        <Indicador rotulo="Até 7 dias" valor={reais(soma(em7) + soma(venc))} tom="sinal"
          detalhe={`${em7.length + venc.length} título(s) (com vencidos)`} href={qp({ quando: '7' })} />
        <Indicador rotulo="Até 30 dias" valor={reais(soma(em30) + soma(venc))} tom="sinal"
          detalhe={`${em30.length + venc.length} título(s) (com vencidos)`} href={qp({ quando: '30' })} />
        <Indicador rotulo="A receber (aberto)" valor={reais(soma(aReceber))} tom="ok"
          detalhe={`${aReceber.length} título(s)`} href={qp({ tipo: 'receita', quando: 'tudo' })} />
      </div>

      {/* Filtros */}
      <div className="nao-imprimir mb-4 flex flex-wrap gap-2 text-sm">
        <span className="font-semibold text-concreto-600 self-center">Mostrar:</span>
        {Object.entries(JANELAS).map(([k, j]) => (
          <Link key={k} href={qp({ quando: k })}
            className={`rounded-md border px-3 py-1.5 font-semibold ${quando === k ? 'border-sinal-500 bg-sinal-500 text-white' : 'border-concreto-300 bg-superficie text-concreto-700 hover:border-sinal-400'}`}>
            {j.rotulo}</Link>))}
        <span className="mx-2 self-center text-concreto-300">|</span>
        <Link href={qp({ tipo: undefined })}
          className={`rounded-md border px-3 py-1.5 font-semibold ${!tipoF ? 'border-sinal-500 bg-sinal-500 text-white' : 'border-concreto-300 bg-superficie text-concreto-700'}`}>Tudo</Link>
        <Link href={qp({ tipo: 'despesa' })}
          className={`rounded-md border px-3 py-1.5 font-semibold ${tipoF === 'despesa' ? 'border-sinal-500 bg-sinal-500 text-white' : 'border-concreto-300 bg-superficie text-concreto-700'}`}>Só a pagar</Link>
        <Link href={qp({ tipo: 'receita' })}
          className={`rounded-md border px-3 py-1.5 font-semibold ${tipoF === 'receita' ? 'border-sinal-500 bg-sinal-500 text-white' : 'border-concreto-300 bg-superficie text-concreto-700'}`}>Só a receber</Link>
        <span className="mx-2 self-center text-concreto-300">|</span>
        <form className="flex gap-1">
          <input type="hidden" name="quando" value={quando} />
          {tipoF && <input type="hidden" name="tipo" value={tipoF} />}
          <select name="obra" defaultValue={sp.obra ?? ''} className="entrada w-auto py-1.5">
            <option value="">Todas as obras</option>
            <option value="adm">Administração central</option>
            {obras?.map((o) => <option key={o.id} value={o.id}>{o.codigo} — {o.nome}</option>)}
          </select>
          <button className="rounded-md border border-concreto-300 bg-superficie px-2 py-1.5 font-semibold">ir</button>
        </form>
      </div>

      {/* TOTAL DESTACADO */}
      <Cartao titulo={`Total a pagar nesta janela — ${janela.rotulo}`} className="mb-5 border-2 border-atraso-500">
        <div className="flex flex-wrap items-baseline gap-5">
          <div>
            <div className="text-4xl font-mono font-bold text-atraso-700">{reais(totalDespesa)}</div>
            <div className="text-xs text-concreto-500">{janela.sub}{sp.obra ? ' · filtrado por obra' : ''}</div>
          </div>
          {totalReceita > 0 && (
            <div className="text-sm text-concreto-700">
              <b>A receber na janela:</b> <span className="font-mono text-ok-700">{reais(totalReceita)}</span>
            </div>)}
        </div>
      </Cartao>

      {/* Grupos */}
      {lista.filter((l) => l.tipo === 'despesa').length === 0
        ? <Vazio>Nada a pagar nesta janela.</Vazio>
        : (<div className="space-y-4">
          {Object.values(grupos).filter((g) => g.lancs.length > 0).map((g) => {
            const subtotal = g.lancs.reduce((s, l) => s + l.valor, 0);
            return (
              <Cartao key={g.chave} titulo={<span className="flex items-center gap-2"><Selo cor={g.cor}>{g.rotulo}</Selo><span className="text-xs text-concreto-500">{g.lancs.length} título(s) · <span className="font-mono text-atraso-700">{reais(subtotal)}</span></span></span>}>
                <div className="overflow-x-auto"><table className="tabela whitespace-nowrap text-sm">
                  <thead><tr>
                    <th>Vencimento</th><th>Descrição</th><th>Obra</th>
                    <th>Favorecido</th><th>Pix</th><th className="text-right">Valor</th>
                  </tr></thead>
                  <tbody>
                    {g.lancs.map((l) => {
                      const d = dias(l.vencimento);
                      const prazo = d < 0 ? `há ${-d}d` : d === 0 ? 'hoje' : `em ${d}d`;
                      return (
                        <tr key={l.id}>
                          <td className="whitespace-nowrap text-xs font-mono">{data(l.vencimento)}<div className="text-[11px] text-concreto-500">{prazo}</div></td>
                          <td><Link className="link" href={`/financeiro/lancamentos/${l.id}`}>{l.descricao}</Link>
                            <div className="text-[11px] text-concreto-500">{codLanc(l.numero)} · {CATEGORIAS_FIN[l.categoria] ?? l.categoria}</div></td>
                          <td className="text-xs">{l.obras?.codigo ?? 'ADM'}</td>
                          <td className="text-xs">{nomeFav(l)}</td>
                          <td className="text-xs font-mono">{pixDe(l) || <span className="text-atencao-700">sem chave</span>}</td>
                          <td className="text-right font-mono font-semibold text-atraso-700">−{reais(l.valor)}</td>
                        </tr>);
                    })}
                    <tr className="bg-concreto-50 font-semibold">
                      <td colSpan={5}>Subtotal</td>
                      <td className="text-right font-mono text-atraso-700">−{reais(subtotal)}</td>
                    </tr>
                  </tbody>
                </table></div>
              </Cartao>);
          })}
        </div>)}

      {/* A receber (se houver na janela) */}
      {listaRec.length > 0 && (
        <Cartao titulo={<span className="flex items-center gap-2"><Selo cor="bg-ok-100 text-ok-800">A receber</Selo><span className="text-xs text-concreto-500">{listaRec.length} título(s) · <span className="font-mono text-ok-700">{reais(totalReceita)}</span></span></span>} className="mt-5">
          <div className="overflow-x-auto"><table className="tabela whitespace-nowrap text-sm">
            <thead><tr><th>Vencimento</th><th>Descrição</th><th>Obra</th><th>Pagador</th><th className="text-right">Valor</th></tr></thead>
            <tbody>
              {listaRec.map((l) => (
                <tr key={l.id}>
                  <td className="whitespace-nowrap text-xs font-mono">{data(l.vencimento)}</td>
                  <td><Link className="link" href={`/financeiro/lancamentos/${l.id}`}>{l.descricao}</Link>
                    <div className="text-[11px] text-concreto-500">{codLanc(l.numero)}</div></td>
                  <td className="text-xs">{l.obras?.codigo ?? 'ADM'}</td>
                  <td className="text-xs">{nomeFav(l)}</td>
                  <td className="text-right font-mono font-semibold text-ok-700">+{reais(l.valor)}</td>
                </tr>))}
            </tbody>
          </table></div>
        </Cartao>)}

      {/* Totais por obra e por categoria (dois cards lado a lado) */}
      {porObra.size > 0 && (
        <div className="mt-5 grid gap-5 lg:grid-cols-2">
          <Cartao titulo="Total por obra (a pagar na janela)">
            <div className="space-y-2">
              {[...porObra.values()].sort((a, b) => b.total - a.total).map((o) => (
                <div key={o.codigo}>
                  <div className="flex justify-between text-sm"><span>{o.codigo === 'ADM' ? 'Administração central' : `${o.codigo} — ${o.nome}`}</span>
                    <span className="font-mono text-atraso-700">−{reais(o.total)} <span className="text-xs text-concreto-500">({o.qtd})</span></span></div>
                  <div className="mt-0.5 h-2 rounded bg-concreto-100"><div className="h-2 rounded bg-atraso-500" style={{ width: `${(o.total / totalDespesa) * 100}%` }} /></div>
                </div>))}
            </div>
          </Cartao>
          <Cartao titulo="Total por categoria (a pagar na janela)">
            <div className="space-y-2">
              {[...porCat.entries()].sort((a, b) => b[1].total - a[1].total).map(([c, v]) => (
                <div key={c}>
                  <div className="flex justify-between text-sm"><span>{c}</span>
                    <span className="font-mono text-atraso-700">−{reais(v.total)} <span className="text-xs text-concreto-500">({v.qtd})</span></span></div>
                  <div className="mt-0.5 h-2 rounded bg-concreto-100"><div className="h-2 rounded bg-sinal-500" style={{ width: `${(v.total / totalDespesa) * 100}%` }} /></div>
                </div>))}
            </div>
          </Cartao>
        </div>)}
    </>
  );
}
