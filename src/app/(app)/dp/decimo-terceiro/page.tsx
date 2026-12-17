import Link from 'next/link';
import { exigirPapel } from '@/lib/sessao';
import { Cabecalho, Cartao, Selo, Vazio } from '@/components/ui';
import { AbasDP } from '@/components/AbasDP';
import { reais } from '@/lib/dominio';
import { BotaoImprimir } from '@/components/BotaoImprimir';
import { BaixarCSV } from '@/components/BaixarCSV';
import { calcularSegundaParcela, ANO, FORA_DA_2A } from '@/lib/decimo/segunda';

export const metadata = { title: '13º salário — 2ª parcela' };

const DATA_PADRAO = '2026-12-18'; // dia 20/12 cai no domingo

export default async function DecimoSegundaParcela({ searchParams }: { searchParams: Promise<{ data?: string }> }) {
  const sp = await searchParams;
  const { supabase } = await exigirPapel('admin', 'rh', 'financeiro');
  const dataPg = sp.data && /^\d{4}-\d{2}-\d{2}$/.test(sp.data) ? sp.data : DATA_PADRAO;
  const linhas = await calcularSegundaParcela(supabase);

  const grupos = new Map<string, typeof linhas>();
  for (const l of linhas) {
    const k = l.vinculo === 'clt_parceira' ? `${l.empresa} (parceira)` : l.vinculo === 'pj' ? 'CAD — PJ' : l.vinculo === 'acordo' ? 'CAD — Contrato' : 'CAD — CLT';
    grupos.set(k, [...(grupos.get(k) ?? []), l]);
  }
  const ordem = ['CAD — CLT', 'CAD — PJ', 'CAD — Contrato'];
  const listaGrupos = [...grupos.entries()].sort(([a], [b]) => (ordem.indexOf(a) + 1 || 99) - (ordem.indexOf(b) + 1 || 99) || a.localeCompare(b));

  const tot = (ls: typeof linhas, k: 'total' | 'pago1' | 'segunda') => ls.reduce((s, l) => s + l[k], 0);
  const confirmadas = linhas.filter((l) => !l.aguardaEmpresa);
  const aguardando = linhas.filter((l) => l.aguardaEmpresa);
  const semPix = linhas.filter((l) => !l.pix && l.segunda > 0 && !l.aguardaEmpresa);
  const [a, m, d] = dataPg.split('-');
  const dataBr = (s: string) => s.split('-').reverse().join('/');

  const csvCab = ['Grupo', 'Funcionário', 'Função', 'Empresa', 'Admissão', 'Avos no ano', 'Base', '13º do ano', '1ª parcela paga', '2ª parcela', 'Pix', 'Como foi calculado', 'Conferir'];
  const csv = listaGrupos.flatMap(([g, ls]) => ls.map((l) => [g, l.nome, l.funcao ?? '', l.empresa ?? '', l.admissao ? dataBr(l.admissao) : '', l.avos, l.base, l.total, l.pago1, l.segunda, l.pix ?? '', l.regra, l.alerta ?? '']));

  return (
    <>
      <Cabecalho titulo="13º salário — 2ª parcela"
        sub={`CLT: líquido do contracheque da contabilidade (13º + médias − 1ª parcela − INSS). PJ, contrato e parceiras: salário ÷ 12 × meses com 15+ dias em ${ANO}, menos a 1ª parcela, sem descontos.`}
        acoes={<BotaoImprimir rotulo="Imprimir / PDF" />} />
      <AbasDP atual="13" />

      {!linhas.length ? <Vazio>Nenhum pagamento da 1ª parcela encontrado.</Vazio> : (<>
        <Cartao titulo="Total da 2ª parcela" className="mb-5 border-2 border-sinal-500">
          <div className="flex flex-wrap items-end justify-between gap-6">
            <div>
              <div className="font-mono text-4xl font-bold text-sinal-700">{reais(tot(confirmadas, 'segunda'))}</div>
              <div className="text-xs text-concreto-500">{confirmadas.length} pessoa(s) · 13º do ano {reais(tot(confirmadas, 'total'))} − 1ª parcela paga {reais(tot(confirmadas, 'pago1'))}</div>
              {aguardando.length > 0 && <div className="mt-1 text-xs text-atencao-800">+ {aguardando.length} de A2/Mundial aguardando valor da empresa (estimativa {reais(tot(aguardando, 'segunda'))}, fora da planilha C6)</div>}
            </div>
            <form className="nao-imprimir flex flex-wrap items-end gap-2" action="/dp/decimo-terceiro/c6" method="get">
              <label><span className="mb-1 block text-xs font-semibold text-concreto-700">Data do pagamento</span>
                <input type="date" name="data" defaultValue={dataPg} className="entrada w-auto" /></label>
              <button className="h-[42px] rounded-md bg-teal-700 px-4 py-2 text-sm font-semibold text-white">⬇ Baixar planilha C6 ({confirmadas.filter((l) => l.pix && l.segunda > 0).length} Pix)</button>
              <BaixarCSV nome={`13-segunda-parcela-${ANO}`} cabecalho={csvCab} linhas={csv} />
            </form>
          </div>
          {semPix.length > 0 && <p className="mt-3 text-xs text-atraso-700">Sem chave Pix (ficam fora da planilha C6): {semPix.map((l) => l.nome).join(', ')}</p>}
          <p className="mt-2 text-xs text-concreto-500">Pagamento sugerido em <b>{`${d}/${m}/${a}`}</b> — o prazo legal é 20/12, que cai no domingo.</p>
        </Cartao>

        <div className="mb-4 space-y-1 rounded-md bg-concreto-50 px-3 py-2 text-xs text-concreto-700">
          <p>ℹ <b>Quem entra:</b> só quem recebeu a 1ª parcela em 20/11. Quem foi retirado daquele pagamento (desligados, IDERES, FÊNIX, Samuel) não entra.</p>
          <p>ℹ <b>Fora desta parcela:</b> {Object.values(FORA_DA_2A).join(' · ')}.</p>
          <p>ℹ <b>A2 e Mundial:</b> a 1ª parcela veio com valor informado pela empresa. A 2ª foi estimada pelo mesmo valor por avo + dezembro e já entra na planilha C6 — se a empresa informar outro valor, ajustar.</p>
          <p>ℹ <b>CLT:</b> valores do contracheque da contabilidade (com INSS e média de HE). Aldeir e Thales têm abatimento de R$ 15,08 e Pedro Henrique de R$ 90,50, porque o contracheque descontou uma 1ª parcela diferente da que a CAD pagou.</p>
        </div>

        {listaGrupos.map(([g, ls]) => (
          <details key={g} open className="mb-3 rounded-lg border border-concreto-200 bg-superficie">
            <summary className="cursor-pointer select-none px-4 py-3 font-semibold text-concreto-800 hover:bg-concreto-50">
              ▸ {g} <span className="text-xs font-normal text-concreto-500">{ls.length} pessoa(s) — 2ª parcela {reais(tot(ls, 'segunda'))}</span>
            </summary>
            <div className="overflow-x-auto border-t border-concreto-200 p-4">
              <table className="tabela whitespace-nowrap text-sm">
                <thead><tr>
                  <th>Funcionário</th><th className="text-right">Avos</th><th className="text-right">13º do ano (bruto)</th>
                  <th className="text-right">1ª paga (20/11)</th><th className="text-right">2ª parcela</th><th>Pix</th><th>Como foi calculado</th>
                </tr></thead>
                <tbody>
                  {ls.map((l) => (
                    <tr key={l.id}>
                      <td>
                        <Link href={`/cadastros/funcionarios/${l.id}`} className="font-semibold text-sinal-700 hover:underline">{l.nome}</Link>
                        <div className="text-xs text-concreto-500">{l.funcao ?? '—'}</div>
                      </td>
                      <td className="text-right font-mono">{l.avos}/12</td>
                      <td className="text-right font-mono">{reais(l.total)}</td>
                      <td className="text-right font-mono text-concreto-500">− {reais(l.pago1)}</td>
                      <td className="text-right font-mono font-bold text-sinal-700">{reais(l.segunda)}</td>
                      <td className="font-mono text-xs">{l.pix ?? <Selo cor="bg-atraso-50 text-atraso-700">sem Pix</Selo>}</td>
                      <td className="whitespace-normal text-xs text-concreto-600" style={{ minWidth: 260 }}>
                        {l.regra}
                        {l.alerta && <div className="mt-1 text-atencao-800">⚠ {l.alerta}</div>}
                      </td>
                    </tr>
                  ))}
                  <tr className="bg-concreto-50 font-semibold">
                    <td colSpan={2}>Totais {g}</td>
                    <td className="text-right font-mono">{reais(tot(ls, 'total'))}</td>
                    <td className="text-right font-mono">− {reais(tot(ls, 'pago1'))}</td>
                    <td className="text-right font-mono text-sinal-700">{reais(tot(ls, 'segunda'))}</td>
                    <td colSpan={2}></td>
                  </tr>
                </tbody>
              </table>
            </div>
          </details>
        ))}
      </>)}
    </>
  );
}
