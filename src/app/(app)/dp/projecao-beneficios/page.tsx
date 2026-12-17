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

// Obras entregues: a equipe só recebe benefício até a data de entrega (inclusive).
const OBRAS_ENTREGUES: Record<string, string> = {
  '74a2a81a-a5db-44b8-b47a-2f4a54905b30': '2026-12-18', // Praça da Bandeira
  '3fa516dc-3335-4f77-bada-63c11d8106dd': '2026-12-18', // Praça da Foice
};
// Quem continua trabalhando mesmo com a obra entregue
const CONTINUAM_APOS_ENTREGA = ['5f6cd700-cbaf-40f6-a12b-0834251f8669']; // Carlos Vitor

// Desligamentos agendados: último dia de trabalho (contrato de experiência não renovado)
const DESLIGAMENTO_EM: Record<string, string> = {
  '629969a1-7430-4642-b1cb-7c334330bf36': '2026-12-18', // Rodrigo Francisco (carpinteiro)
  '9923a8f4-8a2e-4857-81de-9a7fe75108be': '2026-12-18', // Guilherme Vinicius (servente)
};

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
  // Recesso COMEÇA dia 23/12 (o 22/12 ainda é dia útil) e VOLTA dia 04/01 (03/01 é domingo)
  const recessoIni = sp.recini && /^\d{4}-\d{2}-\d{2}$/.test(sp.recini) ? sp.recini : '2026-12-23';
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
  // Vigias NÃO têm recesso — continuam cobrindo a obra todos os dias
  const plantoesVigia = contarPlantoes(ini, fim, null, null);
  const meses = mesesNoPeriodo(ini, fim, recIni, recFim);

  // FONTE DE VERDADE: última competência de benefícios (pega os valor_unitario por pessoa).
  // Projeta esses valores para o período solicitado, multiplicando pelos dias úteis / plantões.
  const { data: compBase } = await supabase.from('beneficio_competencias')
    .select('id, competencia, dias_uteis, observacoes')
    .order('competencia', { ascending: false }).limit(1);
  const competenciaBase = compBase?.[0];

  const { data: linhasBase } = competenciaBase
    ? await supabase.from('beneficio_linhas')
        .select('funcionario_id, tipo, valor_unitario, qtd_dia, dias_retroativos, observacao')
        .eq('competencia_id', competenciaBase.id)
    : { data: [] };

  // Mapa: funcionario_id -> { alimentacao_dia, passagem_dia, eh_vigia_escala }
  type ValorPessoa = { alim: number; pass: number; vigia: boolean; extra: number; extraAlim: number };
  const valoresPessoa = new Map<string, ValorPessoa>();
  (linhasBase ?? []).forEach((l) => {
    const atual = valoresPessoa.get(l.funcionario_id) ?? { alim: 0, pass: 0, vigia: false, extra: 0, extraAlim: 0 };
    const obs = (l.observacao ?? '').toLowerCase();
    const ehVigia = obs.includes('12x36') || obs.includes('plant');
    const unit = Number(l.valor_unitario) * Number(l.qtd_dia ?? 1);
    if (l.tipo === 'alimentacao') atual.alim = unit;
    if (l.tipo === 'passagem') atual.pass = unit;
    // Dias extras já lançados na tanda (ex.: sábado trabalhado, retroativos) — entram uma vez só
    const ex = Math.round(Number(l.dias_retroativos ?? 0) * unit * 100) / 100;
    if (l.tipo === 'alimentacao') atual.extraAlim += ex;
    if (l.tipo === 'passagem') atual.extra += ex;
    if (ehVigia) atual.vigia = true;
    valoresPessoa.set(l.funcionario_id, atual);
  });

  // Cadastros de funcionários pra enriquecer com nome, função, obra
  const idsFunc = [...valoresPessoa.keys()];
  const { data: funcs } = idsFunc.length
    ? await supabase.from('v_funcionarios')
        .select('id, nome, funcao_nome, vinculo, data_admissao, data_demissao, empregador_nome, obra_id, pix, cpf, ativo')
        .in('id', idsFunc).eq('ativo', true)
        .not('id', 'in', `(${EXCLUIR_IDS.join(',')})`)
        .neq('funcao_nome', 'Taxa parceira')
    : { data: [] };

  // Auxílio mensal fixo (Samuel R$ 500 alimentação)
  const idsAtivos = (funcs ?? []).map((f) => f.id);
  const idsPaAux = [...new Set([...idsAtivos, ...idsFunc])];
  const { data: auxilios } = idsPaAux.length
    ? await supabase.from('funcionarios').select('id, nome, auxilio_mensal_fixo, auxilio_mensal_descricao, pix, cpf, obra_id').in('id', idsPaAux)
    : { data: [] };
  const auxMap = new Map((auxilios ?? []).map((a) => [a.id, { valor: Number(a.auxilio_mensal_fixo ?? 0), desc: a.auxilio_mensal_descricao as string | null }]));

  // Pessoas que não aparecem na tanda mas tem auxílio fixo (ex.: Samuel)
  const { data: outrosAux } = await supabase.from('funcionarios')
    .select('id, nome, pix, cpf, obra_id, auxilio_mensal_fixo, auxilio_mensal_descricao, vinculo, funcao_id')
    .gt('auxilio_mensal_fixo', 0).eq('ativo', true).not('id', 'in', `(${EXCLUIR_IDS.join(',')})`);
  const outrosIds = (outrosAux ?? []).map((o) => o.id).filter((id) => !valoresPessoa.has(id));
  const { data: outrosDados } = outrosIds.length
    ? await supabase.from('v_funcionarios')
        .select('id, nome, funcao_nome, vinculo, empregador_nome, obra_id, pix, cpf')
        .in('id', outrosIds)
    : { data: [] };

  const todasObras = [...new Set([...(funcs ?? []).map((f) => f.obra_id), ...(outrosDados ?? []).map((f) => f.obra_id)].filter(Boolean))] as string[];
  const { data: obras } = todasObras.length
    ? await supabase.from('obras').select('id, nome').in('id', todasObras)
    : { data: [] };
  const obraNome = new Map((obras ?? []).map((o) => [o.id, o.nome]));

  // Monta lista final
  const lista: FuncProj[] = [];

  // 1. Pessoas da 2ª tanda — multiplica valor/dia pelos dias úteis OU plantões (vigias)
  (funcs ?? []).forEach((f) => {
    const v = valoresPessoa.get(f.id);
    if (!v) return;
    const ehVigia = v.vigia || (f.funcao_nome ?? '').toLowerCase().includes('vigia');
    // Obra entregue: conta só até a data de entrega (exceto quem continua)
    const entrega = f.obra_id && !CONTINUAM_APOS_ENTREGA.includes(f.id) ? OBRAS_ENTREGUES[f.obra_id] : undefined;
    // Desligamento agendado tem precedência sobre entrega da obra
    const desligamento = DESLIGAMENTO_EM[f.id] ?? (f.data_demissao ?? undefined);
    const dataLimite = desligamento ?? entrega;
    const fimPessoa = dataLimite && toDate(dataLimite) < fim ? toDate(dataLimite) : fim;
    const diasPessoa = fimPessoa === fim ? diasUteis : (() => { const x = contarDiasUteis(ini, fimPessoa, recIni, recFim, contarSabado); return x.uteis + x.sabados; })();
    const plantoesPessoa = fimPessoa === fim ? plantoesVigia : contarPlantoes(ini, fimPessoa, null, null);
    const diasBenef = ehVigia ? plantoesPessoa : diasPessoa;
    const alimentacao = Math.round((diasBenef * v.alim + v.extraAlim) * 100) / 100;
    const passagem = Math.round((diasBenef * v.pass + v.extra) * 100) / 100;
    const aux = auxMap.get(f.id);
    const auxValor = aux ? Math.round(aux.valor * meses * 100) / 100 : 0;
    lista.push({
      id: f.id, nome: f.nome, funcao_nome: f.funcao_nome, vinculo: f.vinculo,
      empregador_nome: f.empregador_nome,
      obra_nome: f.obra_id ? obraNome.get(f.obra_id) ?? null : null,
      pix: f.pix, cpf: f.cpf,
      passagens_dia: null, valor_passagem: v.pass,
      auxilio_mensal_fixo: aux?.valor ?? 0, auxilio_mensal_descricao: aux?.desc ?? null,
      eh_vigia: ehVigia, dias_benef: diasBenef,
      alimentacao, passagem, auxilio_fixo: auxValor,
      total: alimentacao + passagem + auxValor,
    });
  });

  // 2. Pessoas com auxílio fixo que NÃO estão na tanda (ex.: Samuel)
  (outrosDados ?? []).forEach((f) => {
    const aux = auxMap.get(f.id);
    if (!aux || aux.valor <= 0) return;
    const auxValor = Math.round(aux.valor * meses * 100) / 100;
    lista.push({
      id: f.id, nome: f.nome, funcao_nome: f.funcao_nome, vinculo: f.vinculo,
      empregador_nome: f.empregador_nome,
      obra_nome: f.obra_id ? obraNome.get(f.obra_id) ?? null : null,
      pix: f.pix, cpf: f.cpf,
      passagens_dia: null, valor_passagem: 0,
      auxilio_mensal_fixo: aux.valor, auxilio_mensal_descricao: aux.desc,
      eh_vigia: false, dias_benef: 0,
      alimentacao: 0, passagem: 0, auxilio_fixo: auxValor,
      total: auxValor,
    });
  });

  lista.sort((a, b) => a.nome.localeCompare(b.nome));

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
        sub={`Previsão total de ${dataBr(dataIni)} a ${dataBr(dataFim)} usando os valores/dia da última tanda de benefícios como base. ${diasUteis} dia(s) úteis equipe do dia · ${plantoesVigia} plantão(ões) vigias · recesso ${dataBr(recessoIni)} a ${dataBr(recessoFim)} descontado.`}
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
        <p>ℹ <b>Fonte de dados — usa a última competência de Benefícios como base de valor/dia por pessoa.</b></p>
        <ul className="list-disc pl-5 space-y-0.5">
          {competenciaBase && <li>Base: competência <b>{dataBr(competenciaBase.competencia)}</b> ({competenciaBase.observacoes ?? `${competenciaBase.dias_uteis} dias úteis`}).</li>}
          <li><b>Equipe do dia</b> (pedreiros, serventes, carpinteiros, almoxarife, admin): valor/dia da tanda × <b>{diasUteis} dias úteis</b> do período.</li>
          <li><b>Vigias (escala 12x36)</b>: valor/dia da tanda × <b>{plantoesVigia} plantões</b> do período (dia sim, dia não). <b>Vigias não têm recesso</b> — continuam cobrindo a obra.</li>
          <li><b>Auxílio mensal fixo</b> (ex.: Samuel R$ 500 alimentação): valor cheio × <b>{meses} meses</b> distintos do período.</li>
          <li>Recesso de {dataBr(recessoIni)} a {dataBr(recessoFim)} fora da conta para a equipe do dia. <b>Vigias continuam cobrindo a obra normalmente</b>.</li>
          <li>Marcelo (Praça da Bandeira) e Laércio (Praça da Foice) não aparecem — não recebem benefícios.</li>
          <li><b>Praça da Bandeira e Praça da Foice entregues em 18/12</b>: a equipe dessas obras conta só de 15 a 18/12 (4 dias). <b>Carlos Vitor</b> continua normalmente.</li>
          <li><b>Rodrigo Francisco (carpinteiro) e Guilherme Vinicius (servente)</b>: contrato de experiência vencendo 20/12 não será renovado — desligamento 18/12 (sex). Conta só até 18/12.</li>
          <li>Dias extras já lançados na tanda (ex.: sábado 12/12 do Guilherme, retroativos) somam uma vez.</li>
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
