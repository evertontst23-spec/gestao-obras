import { exigirPapel } from '@/lib/sessao';
import { Cabecalho, Cartao, Selo, Vazio } from '@/components/ui';
import { AbasDP } from '@/components/AbasDP';
import { reais } from '@/lib/dominio';
import { BotaoImprimir } from '@/components/BotaoImprimir';
import { BaixarCSV } from '@/components/BaixarCSV';
import Link from 'next/link';

export const metadata = { title: 'Projeção de benefícios — Wellington' };

const ALIMENTACAO_DIA = 22.82;

// IDs excluídos (vigias que não recebem benefícios da CAD + cadastros sintéticos de taxa administrativa)
const EXCLUIR_IDS = [
  '06205691-23da-432d-868f-c424505e8df7', // Marcelo de Almeida (vigia Praça da Bandeira)
  '360187a7-f8e1-49f9-bc83-cadee87fe5d4', // Laércio Honório da Silva (vigia Praça da Foice)
  'd5090560-8cf3-4a3a-9e78-e9a50b1b2b55', // ⚙ IDERES — Taxa administrativa (sintético)
  '23af87a7-5fa2-4925-93e6-ac5f76372a5b', // ⚙ FÊNIX — Taxa administrativa (sintético)
];

type FuncProj = {
  id: string;
  nome: string;
  funcao_nome: string | null;
  vinculo: string;
  empregador_nome: string | null;
  obra_nome: string | null;
  pix: string | null;
  cpf: string | null;
  passagens_dia: number | null;
  valor_passagem: number | null;
  auxilio_mensal_fixo: number;
  auxilio_mensal_descricao: string | null;
  eh_vigia: boolean;
  dias_benef: number;                        // dias que gera alimentação/passagem (plantões p/ vigia, úteis p/ resto)
  alimentacao: number;
  passagem: number;
  auxilio_fixo: number;                      // auxílio mensal × meses do período
  total: number;
};

/** Conta dias úteis (seg-sex, opcional sáb) entre duas datas inclusive, EXCLUINDO o período de recesso. */
function contarDiasUteis(ini: Date, fim: Date, recessoIni: Date | null, recessoFim: Date | null, incluirSabado: boolean): { uteis: number; sabados: number } {
  let uteis = 0, sabados = 0;
  const d = new Date(ini);
  while (d <= fim) {
    const dentroRecesso = recessoIni && recessoFim && d >= recessoIni && d <= recessoFim;
    if (!dentroRecesso) {
      const dow = d.getUTCDay();
      if (dow === 6 && incluirSabado) sabados += 1;
      else if (dow !== 0 && dow !== 6) uteis += 1;
    }
    d.setUTCDate(d.getUTCDate() + 1);
  }
  return { uteis, sabados };
}

/** Conta plantões de vigia 12x36 no período (dia sim, dia não — cerca de metade dos dias calendário). */
function contarPlantoes(ini: Date, fim: Date, recessoIni: Date | null, recessoFim: Date | null): number {
  let total = 0;
  const d = new Date(ini);
  while (d <= fim) {
    const dentroRecesso = recessoIni && recessoFim && d >= recessoIni && d <= recessoFim;
    if (!dentroRecesso) total += 1;
    d.setUTCDate(d.getUTCDate() + 1);
  }
  return Math.ceil(total / 2); // aprox. metade dos dias — plantões
}

/** Nº de MESES DISTINTOS (calendário) no período, excluindo meses cujo único overlap é durante o recesso. */
function mesesNoPeriodo(ini: Date, fim: Date, recessoIni: Date | null, recessoFim: Date | null): number {
  const mesesVisitados = new Set<string>();
  const d = new Date(ini);
  while (d <= fim) {
    const dentroRecesso = recessoIni && recessoFim && d >= recessoIni && d <= recessoFim;
    if (!dentroRecesso) {
      mesesVisitados.add(`${d.getUTCFullYear()}-${d.getUTCMonth()}`);
    }
    d.setUTCDate(d.getUTCDate() + 1);
  }
  return mesesVisitados.size;
}

export default async function ProjecaoBeneficios({ searchParams }: { searchParams: Promise<{ ini?: string; fim?: string; recini?: string; recfim?: string; sabado?: string }> }) {
  const sp = await searchParams;
  const { supabase } = await exigirPapel('admin', 'rh', 'financeiro');

  // Período padrão: 15/12/2026 a 31/01/2027. Recesso padrão: 22/12 a 03/01 (volta 04/01)
  const dataIni = sp.ini && /^\d{4}-\d{2}-\d{2}$/.test(sp.ini) ? sp.ini : '2026-12-15';
  const dataFim = sp.fim && /^\d{4}-\d{2}-\d{2}$/.test(sp.fim) ? sp.fim : '2027-01-31';
  const recessoIni = sp.recini && /^\d{4}-\d{2}-\d{2}$/.test(sp.recini) ? sp.recini : '2026-12-22';
  const recessoFim = sp.recfim && /^\d{4}-\d{2}-\d{2}$/.test(sp.recfim) ? sp.recfim : '2027-01-03';
  const contarSabado = sp.sabado === '1';

  const toDate = (s: string) => {
    const [a, m, d] = s.split('-').map(Number);
    return new Date(Date.UTC(a, m - 1, d));
  };
  const ini = toDate(dataIni);
  const fim = toDate(dataFim);
  const recIni = recessoIni ? toDate(recessoIni) : null;
  const recFim = recessoFim ? toDate(recessoFim) : null;
  const dias = contarDiasUteis(ini, fim, recIni, recFim, contarSabado);
  const diasUteis = dias.uteis + dias.sabados;
  const plantoesVigia = contarPlantoes(ini, fim, recIni, recFim);
  const meses = mesesNoPeriodo(ini, fim, recIni, recFim);

  // Dados da view v_funcionarios (sem as colunas novas de auxílio)
  const { data: funcs } = await supabase.from('v_funcionarios')
    .select('id, nome, funcao_nome, vinculo, data_admissao, data_demissao, empregador_nome, obra_id, pix, cpf, passagens_dia, valor_passagem, ativo')
    .eq('ativo', true)
    .not('id', 'in', `(${EXCLUIR_IDS.join(',')})`)
    .neq('funcao_nome', 'Taxa parceira')
    .order('nome');

  // Busca auxílio mensal fixo direto da tabela base (ainda não está na view)
  const idsFunc = (funcs ?? []).map((f) => f.id);
  const { data: auxilios } = idsFunc.length
    ? await supabase.from('funcionarios').select('id, auxilio_mensal_fixo, auxilio_mensal_descricao').in('id', idsFunc)
    : { data: [] };
  const auxMap = new Map((auxilios ?? []).map((a) => [a.id, { valor: Number(a.auxilio_mensal_fixo ?? 0), desc: a.auxilio_mensal_descricao as string | null }]));

  const obraIds = [...new Set((funcs ?? []).map((f) => f.obra_id).filter(Boolean))] as string[];
  const { data: obras } = obraIds.length
    ? await supabase.from('obras').select('id, nome').in('id', obraIds)
    : { data: [] };
  const obraNome = new Map((obras ?? []).map((o) => [o.id, o.nome]));

  const lista: FuncProj[] = (funcs ?? [])
    .filter((f) => !f.data_demissao || f.data_demissao >= dataIni)
    .map((f) => {
      const ehVigia = (f.funcao_nome ?? '').toLowerCase().includes('vigia');
      const diasBenef = ehVigia ? plantoesVigia : diasUteis;
      const alimentacao = Math.round(diasBenef * ALIMENTACAO_DIA * 100) / 100;
      const passDia = Number(f.passagens_dia ?? 0);
      const valorPass = Number(f.valor_passagem ?? 0);
      const passagem = Math.round(diasBenef * passDia * valorPass * 100) / 100;
      const aux = auxMap.get(f.id);
      const auxValor = aux ? Math.round(aux.valor * meses * 100) / 100 : 0;
      return {
        id: f.id, nome: f.nome, funcao_nome: f.funcao_nome, vinculo: f.vinculo,
        empregador_nome: f.empregador_nome,
        obra_nome: f.obra_id ? obraNome.get(f.obra_id) ?? null : null,
        pix: f.pix, cpf: f.cpf,
        passagens_dia: f.passagens_dia, valor_passagem: f.valor_passagem,
        auxilio_mensal_fixo: aux?.valor ?? 0,
        auxilio_mensal_descricao: aux?.desc ?? null,
        eh_vigia: ehVigia, dias_benef: diasBenef,
        alimentacao, passagem, auxilio_fixo: auxValor,
        total: alimentacao + passagem + auxValor,
      };
    });

  const porObra = new Map<string, FuncProj[]>();
  lista.forEach((l) => {
    const k = l.obra_nome ?? 'Sem obra';
    porObra.set(k, [...(porObra.get(k) ?? []), l]);
  });
  const grupos = [...porObra.entries()].sort(([a], [b]) => a.localeCompare(b));

  const totAlimentacao = lista.reduce((s, l) => s + l.alimentacao, 0);
  const totPassagem = lista.reduce((s, l) => s + l.passagem, 0);
  const totAuxilio = lista.reduce((s, l) => s + l.auxilio_fixo, 0);
  const totGeral = totAlimentacao + totPassagem + totAuxilio;

  const dataBr = (d: string) => d.split('-').reverse().join('/');

  const csvCab = ['Obra', 'Funcionário', 'Função', 'Vínculo', 'CPF', 'Pix', 'Regra', 'Dias/plantões', 'Alimentação', 'Passagem', 'Auxílio fixo', 'TOTAL'];
  const csv = lista.map((l) => [
    l.obra_nome ?? 'Sem obra',
    l.nome, l.funcao_nome ?? '', l.vinculo.toUpperCase(),
    l.cpf ?? '', l.pix ?? '',
    l.eh_vigia ? 'Vigia 12x36' : 'Dias úteis',
    l.dias_benef, l.alimentacao, l.passagem, l.auxilio_fixo, l.total,
  ]);

  return (
    <>
      <Cabecalho titulo="Projeção de benefícios — Wellington"
        sub={`Previsão total de benefícios (alimentação + passagem + auxílios fixos) de ${dataBr(dataIni)} a ${dataBr(dataFim)}. ${diasUteis} dia(s) úteis p/ a equipe do dia · ${plantoesVigia} plantão(ões) p/ vigias 12x36. Recesso descontado: ${dataBr(recessoIni)} a ${dataBr(recessoFim)}.`}
        acoes={<BotaoImprimir rotulo="Imprimir / PDF" />} />
      <AbasDP atual="proj" />

      <div className="nao-imprimir mb-4 flex flex-wrap items-end gap-3 rounded-lg border border-concreto-200 bg-superficie p-3 text-sm">
        <form id="filtro" className="contents">
          <div>
            <div className="mb-1 text-xs font-semibold uppercase tracking-wide text-concreto-500">Período da projeção</div>
            <div className="flex gap-2">
              <label><span className="mb-1 block text-xs font-semibold text-concreto-700">De</span>
                <input type="date" name="ini" defaultValue={dataIni} className="entrada w-auto" /></label>
              <label><span className="mb-1 block text-xs font-semibold text-concreto-700">até</span>
                <input type="date" name="fim" defaultValue={dataFim} className="entrada w-auto" /></label>
            </div>
          </div>
          <div>
            <div className="mb-1 text-xs font-semibold uppercase tracking-wide text-concreto-500">Recesso (descontado)</div>
            <div className="flex gap-2">
              <label><span className="mb-1 block text-xs font-semibold text-concreto-700">De</span>
                <input type="date" name="recini" defaultValue={recessoIni} className="entrada w-auto" /></label>
              <label><span className="mb-1 block text-xs font-semibold text-concreto-700">até</span>
                <input type="date" name="recfim" defaultValue={recessoFim} className="entrada w-auto" /></label>
            </div>
          </div>
          <label className="flex items-center gap-2 pt-5">
            <input type="checkbox" name="sabado" value="1" defaultChecked={contarSabado} />
            Contar sábado como dia útil (equipe do dia)
          </label>
          <button className="h-[42px] rounded-md bg-concreto-800 px-4 py-2 text-sm font-semibold text-white">Recalcular</button>
        </form>
        <div className="ml-auto pt-5">
          <BaixarCSV nome={`projecao-beneficios-${dataIni}-a-${dataFim}`} cabecalho={csvCab} linhas={csv} />
        </div>
      </div>

      <Cartao titulo="Total que o Wellington precisa disponibilizar" className="mb-5 border-2 border-sinal-500">
        <div className="flex flex-wrap items-baseline gap-6">
          <div>
            <div className="text-4xl font-mono font-bold text-sinal-700">{reais(totGeral)}</div>
            <div className="text-xs text-concreto-500">{lista.length} pessoa(s) · {diasUteis} úteis · {plantoesVigia} plantões vigia · {meses} mês(es)</div>
          </div>
          <div className="text-xs text-concreto-600 leading-relaxed">
            <div><b>Alimentação:</b> {reais(totAlimentacao)}</div>
            <div><b>Passagem:</b> {reais(totPassagem)} <span className="text-concreto-500">(só quem tem passagem cadastrada)</span></div>
            {totAuxilio > 0 && <div><b>Auxílio fixo mensal:</b> {reais(totAuxilio)} <span className="text-concreto-500">(valor/mês × {meses} meses no período)</span></div>}
          </div>
        </div>
      </Cartao>

      <div className="mb-3 rounded-md bg-concreto-50 px-3 py-2 text-xs text-concreto-700 space-y-1">
        <p>ℹ <b>Regras aplicadas:</b></p>
        <ul className="list-disc pl-5 space-y-0.5">
          <li><b>Equipe do dia</b> (pedreiros, serventes, carpinteiros, almoxarife, admin): {diasUteis} dias úteis × R$ 22,82 (alimentação) + passagem × dias (quem tem cadastrada).</li>
          <li><b>Vigias (escala 12x36)</b>: {plantoesVigia} plantões no período (dia sim, dia não) × R$ 22,82 (alimentação) + passagem × plantões.</li>
          <li><b>Auxílio mensal fixo</b> (ex.: Samuel R$ 500 alimentação mensal): valor cheio × {meses} meses distintos do período.</li>
          <li>Recesso de {dataBr(recessoIni)} a {dataBr(recessoFim)} fora da conta — ninguém trabalha nesse período.</li>
          <li>Marcelo (Praça da Bandeira) e Laércio (Praça da Foice) não aparecem — não recebem benefícios.</li>
        </ul>
      </div>

      {!grupos.length ? <Vazio>Nenhum funcionário ativo no período.</Vazio>
        : grupos.map(([obra, ls]) => {
          const tAlim = ls.reduce((s, l) => s + l.alimentacao, 0);
          const tPass = ls.reduce((s, l) => s + l.passagem, 0);
          const tAux = ls.reduce((s, l) => s + l.auxilio_fixo, 0);
          const tTot = tAlim + tPass + tAux;
          return (
            <details key={obra} className="mb-3 rounded-lg border border-concreto-200 bg-superficie" open>
              <summary className="cursor-pointer select-none px-4 py-3 font-semibold text-concreto-800 hover:bg-concreto-50">
                ▸ {obra} &nbsp;<span className="text-xs font-normal text-concreto-500">{ls.length} pessoa(s) — {reais(tTot)}</span>
              </summary>
              <div className="border-t border-concreto-200 p-4 overflow-x-auto">
                <table className="tabela whitespace-nowrap text-sm">
                  <thead><tr>
                    <th>Funcionário</th>
                    <th>Função</th>
                    <th className="text-right">Regra</th>
                    <th className="text-right">Alimentação</th>
                    <th className="text-right">Passagem</th>
                    <th className="text-right">Auxílio fixo</th>
                    <th className="text-right">Total</th>
                  </tr></thead>
                  <tbody>
                    {ls.map((l) => (
                      <tr key={l.id}>
                        <td><Link href={`/cadastros/funcionarios/${l.id}`} className="font-semibold text-sinal-700 hover:underline">{l.nome}</Link>
                          {l.empregador_nome && l.empregador_nome !== 'CAD' && <Selo cor="bg-sinal-100 text-sinal-800">{l.empregador_nome}</Selo>}
                          {l.vinculo !== 'clt' && <Selo cor="bg-concreto-200 text-concreto-700">{l.vinculo.toUpperCase()}</Selo>}
                        </td>
                        <td className="text-xs text-concreto-600">{l.funcao_nome ?? '—'}</td>
                        <td className="text-right text-xs text-concreto-500">{l.eh_vigia ? `${l.dias_benef} plantões` : `${l.dias_benef} úteis`}</td>
                        <td className="text-right font-mono">{reais(l.alimentacao)}</td>
                        <td className="text-right font-mono text-xs">{l.passagem > 0 ? reais(l.passagem) : '—'}</td>
                        <td className="text-right font-mono text-xs">
                          {l.auxilio_fixo > 0
                            ? <span title={l.auxilio_mensal_descricao ?? ''}>{reais(l.auxilio_fixo)}</span>
                            : '—'}
                        </td>
                        <td className="text-right font-mono font-bold text-sinal-700">{reais(l.total)}</td>
                      </tr>
                    ))}
                    <tr className="bg-concreto-50 font-semibold">
                      <td colSpan={3}>Totais {obra}</td>
                      <td className="text-right font-mono">{reais(tAlim)}</td>
                      <td className="text-right font-mono">{reais(tPass)}</td>
                      <td className="text-right font-mono">{tAux > 0 ? reais(tAux) : '—'}</td>
                      <td className="text-right font-mono text-sinal-700">{reais(tTot)}</td>
                    </tr>
                  </tbody>
                </table>
              </div>
            </details>
          );
        })}
    </>
  );
}
