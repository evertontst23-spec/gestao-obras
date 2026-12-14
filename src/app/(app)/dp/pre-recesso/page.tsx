import { exigirPapel } from '@/lib/sessao';
import { Cabecalho, Cartao, Selo, Vazio } from '@/components/ui';
import { AbasDP } from '@/components/AbasDP';
import { reais } from '@/lib/dominio';
import { BotaoImprimir } from '@/components/BotaoImprimir';
import { BaixarCSV } from '@/components/BaixarCSV';
import Link from 'next/link';

export const metadata = { title: 'Pré-recesso — benefícios' };

// Alimentação padrão por dia útil trabalhado (Ipojuca)
const ALIMENTACAO_DIA = 22.82;

// IDs EXCLUÍDOS (vigias que não recebem benefícios + cadastros sintéticos de taxa administrativa)
const EXCLUIR_IDS = [
  '06205691-23da-432d-868f-c424505e8df7', // Marcelo de Almeida (vigia Praça da Bandeira)
  '360187a7-f8e1-49f9-bc83-cadee87fe5d4', // Laércio Honório da Silva (vigia Praça da Foice)
  'd5090560-8cf3-4a3a-9e78-e9a50b1b2b55', // ⚙ IDERES — Taxa administrativa (sintético, não é funcionário)
  '23af87a7-5fa2-4925-93e6-ac5f76372a5b', // ⚙ FÊNIX — Taxa administrativa (sintético, não é funcionário)
];

type FuncPre = {
  id: string;
  nome: string;
  funcao_nome: string | null;
  vinculo: string;
  data_admissao: string | null;
  data_demissao: string | null;
  empregador_nome: string | null;
  obra_nome: string | null;
  pix: string | null;
  cpf: string | null;
  passagens_dia: number | null;
  valor_passagem: number | null;
  dias_uteis: number;
  alimentacao: number;
  passagem: number;
  total: number;
};

/** Conta dias úteis (seg-sex, opcional sáb) entre duas datas inclusive. */
function contarDiasUteis(ini: Date, fim: Date): { uteis: number; sabados: number } {
  let uteis = 0, sabados = 0;
  const d = new Date(ini);
  while (d <= fim) {
    const dow = d.getUTCDay(); // 0=dom, 6=sab
    if (dow === 6) sabados += 1;
    else if (dow !== 0) uteis += 1;
    d.setUTCDate(d.getUTCDate() + 1);
  }
  return { uteis, sabados };
}

export default async function PreRecesso({ searchParams }: { searchParams: Promise<{ ini?: string; fim?: string; sabado?: string }> }) {
  const sp = await searchParams;
  const { supabase } = await exigirPapel('admin', 'rh', 'financeiro');

  // Período do pré-recesso (configurável)
  const hoje = new Date().toLocaleDateString('en-CA', { timeZone: 'America/Recife' });
  const dataIni = sp.ini && /^\d{4}-\d{2}-\d{2}$/.test(sp.ini) ? sp.ini : hoje;
  const ultimoDiaUtil = '2026-12-19'; // sexta antes do recesso 22/12
  const dataFim = sp.fim && /^\d{4}-\d{2}-\d{2}$/.test(sp.fim) ? sp.fim : ultimoDiaUtil;
  const contarSabado = sp.sabado === '1';

  const [ai, mi, di] = dataIni.split('-').map(Number);
  const [af, mf, df] = dataFim.split('-').map(Number);
  const ini = new Date(Date.UTC(ai, mi - 1, di));
  const fim = new Date(Date.UTC(af, mf - 1, df));
  const dias = contarDiasUteis(ini, fim);
  const diasUteis = contarSabado ? (dias.uteis + dias.sabados) : dias.uteis;

  // Busca todos os funcionários ativos (exclui vigias Marcelo/Laércio + cadastros sintéticos de taxa)
  const { data: funcs } = await supabase.from('v_funcionarios')
    .select('id, nome, funcao_nome, vinculo, data_admissao, data_demissao, empregador_nome, obra_id, pix, cpf, passagens_dia, valor_passagem, ativo')
    .eq('ativo', true)
    .not('id', 'in', `(${EXCLUIR_IDS.join(',')})`)
    .neq('funcao_nome', 'Taxa parceira')
    .order('nome');

  const obraIds = [...new Set((funcs ?? []).map((f) => f.obra_id).filter(Boolean))] as string[];
  const { data: obras } = obraIds.length
    ? await supabase.from('obras').select('id, nome').in('id', obraIds)
    : { data: [] };
  const obraNome = new Map((obras ?? []).map((o) => [o.id, o.nome]));

  // Calcula só BENEFÍCIOS (alimentação + passagem) por funcionário — sem salário
  const lista: FuncPre[] = (funcs ?? [])
    .filter((f) => !f.data_demissao || f.data_demissao >= dataIni)
    .map((f) => {
      const alimentacao = Math.round(diasUteis * ALIMENTACAO_DIA * 100) / 100;
      const passDia = Number(f.passagens_dia ?? 0);
      const valorPass = Number(f.valor_passagem ?? 0);
      const passagem = Math.round(diasUteis * passDia * valorPass * 100) / 100;
      return {
        id: f.id, nome: f.nome, funcao_nome: f.funcao_nome, vinculo: f.vinculo,
        data_admissao: f.data_admissao, data_demissao: f.data_demissao,
        empregador_nome: f.empregador_nome,
        obra_nome: f.obra_id ? obraNome.get(f.obra_id) ?? null : null,
        pix: f.pix, cpf: f.cpf,
        passagens_dia: f.passagens_dia, valor_passagem: f.valor_passagem,
        dias_uteis: diasUteis,
        alimentacao, passagem,
        total: alimentacao + passagem,
      };
    });

  // Agrupa por obra
  const porObra = new Map<string, FuncPre[]>();
  lista.forEach((l) => {
    const k = l.obra_nome ?? 'Sem obra';
    porObra.set(k, [...(porObra.get(k) ?? []), l]);
  });
  const grupos = [...porObra.entries()].sort(([a], [b]) => a.localeCompare(b));

  const totAlimentacao = lista.reduce((s, l) => s + l.alimentacao, 0);
  const totPassagem = lista.reduce((s, l) => s + l.passagem, 0);
  const totGeral = totAlimentacao + totPassagem;

  const dataBr = (d: string) => d.split('-').reverse().join('/');

  const csvCab = ['Obra', 'Funcionário', 'Função', 'Vínculo', 'CPF', 'Pix', 'Dias úteis', 'Alimentação', 'Passagem', 'TOTAL'];
  const csv = lista.map((l) => [
    l.obra_nome ?? 'Sem obra',
    l.nome,
    l.funcao_nome ?? '',
    l.vinculo.toUpperCase(),
    l.cpf ?? '',
    l.pix ?? '',
    l.dias_uteis,
    l.alimentacao,
    l.passagem,
    l.total,
  ]);

  return (
    <>
      <Cabecalho titulo="Pré-recesso 22/12 — Benefícios"
        sub={`Benefícios (alimentação + passagem) dos dias úteis restantes antes do recesso. Período: ${dataBr(dataIni)} a ${dataBr(dataFim)} — ${diasUteis} dia(s) úteis${contarSabado && dias.sabados ? ` (inclui ${dias.sabados} sábado${dias.sabados > 1 ? 's' : ''})` : ''}.`}
        acoes={<BotaoImprimir rotulo="Imprimir / PDF" />} />
      <AbasDP atual="rec" />

      <div className="nao-imprimir mb-4 flex flex-wrap items-end gap-3 rounded-lg border border-concreto-200 bg-superficie p-3 text-sm">
        <form id="filtro" className="contents">
          <label><span className="mb-1 block font-semibold text-concreto-700">Período de</span>
            <input type="date" name="ini" defaultValue={dataIni} className="entrada w-auto" /></label>
          <label><span className="mb-1 block font-semibold text-concreto-700">até</span>
            <input type="date" name="fim" defaultValue={dataFim} className="entrada w-auto" /></label>
          <label className="flex items-center gap-2">
            <input type="checkbox" name="sabado" value="1" defaultChecked={contarSabado} />
            Contar sábado como dia útil
          </label>
          <button className="rounded-md bg-concreto-800 px-4 py-2 text-sm font-semibold text-white">Recalcular</button>
        </form>
        <div className="ml-auto">
          <BaixarCSV nome={`pre-recesso-beneficios-${dataIni}-a-${dataFim}`} cabecalho={csvCab} linhas={csv} />
        </div>
      </div>

      <Cartao titulo="Total de benefícios — Pré-recesso" className="mb-5 border-2 border-sinal-500">
        <div className="flex flex-wrap items-baseline gap-6">
          <div>
            <div className="text-4xl font-mono font-bold text-sinal-700">{reais(totGeral)}</div>
            <div className="text-xs text-concreto-500">{lista.length} pessoa(s) · {diasUteis} dia(s) útil(eis)</div>
          </div>
          <div className="text-xs text-concreto-600 leading-relaxed">
            <div><b>Alimentação:</b> {reais(totAlimentacao)} <span className="text-concreto-500">({diasUteis} × R$ 22,82 × {lista.length} pessoas)</span></div>
            <div><b>Passagem:</b> {reais(totPassagem)} <span className="text-concreto-500">(só quem tem passagem cadastrada)</span></div>
          </div>
        </div>
      </Cartao>

      <p className="mb-3 rounded-md bg-concreto-50 px-3 py-2 text-xs text-concreto-700">
        ℹ Esta tela mostra APENAS <b>benefícios</b> (alimentação + passagem) dos dias restantes até o recesso — <b>não entra salário</b>, salário é visto no Fechamento mensal.
        Os 2 vigias que <b>não recebem benefícios</b> (<b>Marcelo</b> da Praça da Bandeira e <b>Laércio</b> da Praça da Foice) ficam fora desta tela.
      </p>

      {!grupos.length ? <Vazio>Nenhum funcionário ativo no período.</Vazio>
        : grupos.map(([obra, ls]) => {
          const tAlim = ls.reduce((s, l) => s + l.alimentacao, 0);
          const tPass = ls.reduce((s, l) => s + l.passagem, 0);
          const tTot = tAlim + tPass;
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
                    <th className="text-right">Alimentação</th>
                    <th className="text-right">Passagem</th>
                    <th className="text-right">Total</th>
                    <th>Pix</th>
                  </tr></thead>
                  <tbody>
                    {ls.map((l) => (
                      <tr key={l.id}>
                        <td><Link href={`/cadastros/funcionarios/${l.id}`} className="font-semibold text-sinal-700 hover:underline">{l.nome}</Link>
                          {l.empregador_nome && l.empregador_nome !== 'CAD' && <Selo cor="bg-sinal-100 text-sinal-800">{l.empregador_nome}</Selo>}
                          {l.vinculo !== 'clt' && <Selo cor="bg-concreto-200 text-concreto-700">{l.vinculo.toUpperCase()}</Selo>}
                        </td>
                        <td className="text-xs text-concreto-600">{l.funcao_nome ?? '—'}</td>
                        <td className="text-right font-mono">{reais(l.alimentacao)}</td>
                        <td className="text-right font-mono text-xs">{l.passagem > 0 ? reais(l.passagem) : '—'}</td>
                        <td className="text-right font-mono font-bold text-sinal-700">{reais(l.total)}</td>
                        <td className="font-mono text-xs">{l.pix ?? <span className="text-atraso-600">⚠ sem Pix</span>}</td>
                      </tr>
                    ))}
                    <tr className="bg-concreto-50 font-semibold">
                      <td colSpan={2}>Totais {obra}</td>
                      <td className="text-right font-mono">{reais(tAlim)}</td>
                      <td className="text-right font-mono">{reais(tPass)}</td>
                      <td className="text-right font-mono text-sinal-700">{reais(tTot)}</td>
                      <td></td>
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
