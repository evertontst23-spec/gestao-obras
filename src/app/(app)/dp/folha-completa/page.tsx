import { exigirPapel } from '@/lib/sessao';
import { Cabecalho, Cartao, Indicador, Selo, Vazio } from '@/components/ui';
import { AbasDP, mesAtual, nomeMes } from '@/components/AbasDP';
import { BotaoImprimir } from '@/components/BotaoImprimir';
import { BaixarCSV } from '@/components/BaixarCSV';
import { Botao, FormAcao } from '@/components/formulario';
import { reais } from '@/lib/dominio';
import { gerarPreviaFolha, fecharAdto, fecharFolhaMes } from './acoes';
import Link from 'next/link';

export const metadata = { title: 'Folha completa' };

type Linha = {
  id: string;
  folha_mes_id: string;
  funcionario_id: string;
  funcionario_nome: string;
  cpf: string | null;
  pix: string | null;
  tipo_vinculo: 'clt_cad' | 'clt_parceira' | 'pj' | 'contrato' | 'terceiro';
  empregador_nome: string | null;
  obra_codigo: string | null;
  funcao: string | null;
  salario_base: number;
  horas_extras_util_h: number; horas_extras_util_valor: number;
  horas_extras_100_h: number; horas_extras_100_valor: number;
  dsr_he: number;
  adic_noturno_valor: number;
  faltas_dias: number; desconto_faltas: number;
  alimentacao_valor: number;
  bruto: number; inss: number; liquido_estimado: number;
  adto_valor: number; adto_pago_em: string | null;
  saldo_valor: number; saldo_pago_em: string | null;
  retroativo_valor: number;
  congelado_em_adto: string | null;
  congelado_em_folha: string | null;
};

type Folha = {
  id: string;
  competencia: string;
  status: 'prevista' | 'adto_fechado' | 'folha_fechada';
  adto_fechado_em: string | null;
  folha_fechada_em: string | null;
};

const VINCULOS: Record<Linha['tipo_vinculo'], { rotulo: string; cor: string }> = {
  clt_cad: { rotulo: 'CLT CAD', cor: 'bg-sinal-100 text-sinal-800 ring-sinal-200' },
  clt_parceira: { rotulo: 'CLT parceira', cor: 'bg-concreto-100 text-concreto-800 ring-concreto-200' },
  pj: { rotulo: 'PJ', cor: 'bg-atraso-100 text-atraso-800 ring-atraso-200' },
  contrato: { rotulo: 'Contrato', cor: 'bg-atencao-100 text-atencao-800 ring-atencao-200' },
  terceiro: { rotulo: 'Terceirizado', cor: 'bg-concreto-100 text-concreto-700 ring-concreto-200' },
};

const STATUS_FOLHA = {
  prevista: { rotulo: 'Prévia (recalcula)', cor: 'bg-atencao-100 text-atencao-800 ring-atencao-200' },
  adto_fechado: { rotulo: 'Adto fechado', cor: 'bg-sinal-100 text-sinal-800 ring-sinal-200' },
  folha_fechada: { rotulo: 'Folha fechada', cor: 'bg-ok-100 text-ok-800 ring-ok-200' },
} as const;

export default async function FolhaCompleta({ searchParams }: { searchParams: Promise<{ mes?: string; vinculo?: string; empregador?: string }> }) {
  const sp = await searchParams;
  const { supabase } = await exigirPapel('admin', 'rh', 'financeiro');
  const mes = sp.mes && /^\d{4}-\d{2}$/.test(sp.mes) ? sp.mes : mesAtual();

  const [{ data: folhaRaw }, { data: linhasRaw }, { data: comps }] = await Promise.all([
    supabase.from('folhas_mes').select('id, competencia, status, adto_fechado_em, folha_fechada_em').eq('competencia', `${mes}-01`).maybeSingle(),
    supabase.from('v_folha_linhas').select('*').eq('competencia', `${mes}-01`).order('empregador_nome').order('funcionario_nome'),
    supabase.from('folhas_mes').select('competencia').order('competencia', { ascending: false }).limit(24),
  ]);
  const folha = folhaRaw as Folha | null;
  const todasLinhas = (linhasRaw ?? []) as Linha[];

  const vinculo = sp.vinculo && sp.vinculo in VINCULOS ? sp.vinculo : null;
  const empregador = sp.empregador ?? null;
  const linhas = todasLinhas.filter((l) => (!vinculo || l.tipo_vinculo === vinculo) && (!empregador || l.empregador_nome === empregador));

  const empregadores = [...new Set(todasLinhas.map((l) => l.empregador_nome).filter(Boolean))].sort() as string[];
  const compsUnicas = [...new Set((comps ?? []).map((m) => m.competencia.slice(0, 7)))];
  if (!compsUnicas.includes(mes)) compsUnicas.unshift(mes);

  const sum = (campo: keyof Linha) => linhas.reduce((s, l) => s + (Number(l[campo]) || 0), 0);
  const totBruto = sum('bruto');
  const totInss = sum('inss');
  const totLiq = sum('liquido_estimado');
  const totAdto = sum('adto_valor');
  const totSaldo = sum('saldo_valor');
  const totRetro = sum('retroativo_valor');
  const porVinculo = linhas.reduce<Record<string, number>>((acc, l) => { acc[l.tipo_vinculo] = (acc[l.tipo_vinculo] ?? 0) + 1; return acc; }, {});

  const csvCab = ['Funcionário', 'CPF', 'Vínculo', 'Empregador', 'Função', 'Obra', 'Salário', 'HE 70%', 'HE 100%', 'DSR', 'Adic. not.', 'Faltas', 'Desc. faltas', 'Alimentação', 'Bruto', 'INSS', 'Líquido', 'Adto 20', 'Saldo 05', 'Retroativo', 'PIX'];
  const csv = linhas.map((l) => [l.funcionario_nome, l.cpf ?? '', VINCULOS[l.tipo_vinculo].rotulo, l.empregador_nome ?? '', l.funcao ?? '', l.obra_codigo ?? '', l.salario_base, l.horas_extras_util_valor, l.horas_extras_100_valor, l.dsr_he, l.adic_noturno_valor, l.faltas_dias, l.desconto_faltas, l.alimentacao_valor, l.bruto, l.inss, l.liquido_estimado, l.adto_valor, l.saldo_valor, l.retroativo_valor, l.pix ?? '']);

  const temFolha = Boolean(folha);
  const statusTag = folha ? STATUS_FOLHA[folha.status] : STATUS_FOLHA.prevista;

  return (
    <>
      <Cabecalho titulo="Folha completa" sub="Uma tela com todos os funcionários (CLT CAD, CLT parceiras, PJ, contrato), com horas extras, faltas, benefícios, adto e saldo — por competência."
        acoes={<BotaoImprimir rotulo="Imprimir / PDF" />} />
      <AbasDP atual="folha2" mes={mes} />

      <div className="nao-imprimir mb-4 flex flex-wrap items-center gap-2 text-sm">
        <span className="font-semibold text-concreto-600">Mês:</span>
        {compsUnicas.map((c) => (
          <Link key={c} href={`/dp/folha-completa?mes=${c}`} className={`rounded-md border px-3 py-1.5 text-sm font-semibold capitalize ${c === mes ? 'border-sinal-500 bg-sinal-500 text-white' : 'border-concreto-300 bg-superficie text-concreto-700 hover:border-sinal-400'}`}>{nomeMes(c)}</Link>
        ))}
        <form className="flex items-center gap-1"><input type="month" name="mes" defaultValue={mes} className="entrada w-auto py-1.5" /><button className="rounded-md border border-concreto-300 bg-superficie px-2 py-1.5 font-semibold">ir</button></form>
      </div>

      <Cartao titulo={`Folha de ${nomeMes(mes)}`} className="mb-5"
        acoes={<Selo cor={statusTag.cor}>{statusTag.rotulo}</Selo>}>
        <div className="flex flex-wrap items-center gap-3 text-sm">
          <FormAcao acao={gerarPreviaFolha}>
            <input type="hidden" name="mes" value={mes} />
            <Botao variante="secundario">{temFolha ? 'Atualizar prévia' : 'Gerar prévia'}</Botao>
          </FormAcao>
          {temFolha && folha!.status === 'prevista' && (
            <FormAcao acao={fecharAdto}>
              <input type="hidden" name="mes" value={mes} />
              <Botao variante="primario">Fechar adto (dia 20)</Botao>
            </FormAcao>
          )}
          {temFolha && folha!.status !== 'folha_fechada' && (
            <FormAcao acao={fecharFolhaMes}>
              <input type="hidden" name="mes" value={mes} />
              <Botao variante="primario">Fechar folha do mês</Botao>
            </FormAcao>
          )}
          {temFolha && folha!.folha_fechada_em && (
            <span className="text-xs text-concreto-500">Fechada em {new Date(folha!.folha_fechada_em).toLocaleString('pt-BR', { timeZone: 'America/Recife' })}</span>
          )}
        </div>
        <p className="mt-3 text-xs text-concreto-500 leading-relaxed">
          <b>Prévia:</b> os valores recalculam conforme você edita ponto, horas extras e cadastros.<br/>
          <b>Adto fechado:</b> trava a parte do dia 20. A segunda metade do mês continua recalculando.<br/>
          <b>Folha fechada:</b> trava tudo. A partir daqui os valores viram histórico e não mudam mais, mesmo se o contracheque do PROART chegar diferente.
        </p>
      </Cartao>

      {!temFolha || !linhas.length ? (
        <Vazio>Nenhuma linha para {nomeMes(mes)}. Clique em <b>Gerar prévia</b> para montar a folha.</Vazio>
      ) : (
        <>
          <div className="mb-5 grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
            <Indicador rotulo="Funcionários" valor={linhas.length} detalhe={Object.entries(porVinculo).map(([k, v]) => `${VINCULOS[k as Linha['tipo_vinculo']]?.rotulo ?? k}: ${v}`).join(' · ')} />
            <Indicador rotulo="Bruto" valor={reais(totBruto)} tom="neutro" detalhe={`INSS: ${reais(totInss)}`} />
            <Indicador rotulo="Líquido" valor={reais(totLiq)} tom="ok" detalhe={`Adto: ${reais(totAdto)} · Saldo: ${reais(totSaldo)}`} />
            <Indicador rotulo="Retroativos" valor={reais(totRetro)} tom={totRetro > 0 ? 'atencao' : 'neutro'} detalhe="A pagar à parte" />
          </div>

          <div className="nao-imprimir mb-3 flex flex-wrap items-center gap-2 text-sm">
            <span className="font-semibold text-concreto-600">Vínculo:</span>
            <Link href={`/dp/folha-completa?mes=${mes}`} className={`rounded-md border px-2 py-1 text-xs font-semibold ${!vinculo ? 'border-sinal-500 bg-sinal-500 text-white' : 'border-concreto-300 bg-superficie text-concreto-700'}`}>Todos</Link>
            {Object.entries(VINCULOS).map(([k, v]) => (
              <Link key={k} href={`/dp/folha-completa?mes=${mes}&vinculo=${k}`} className={`rounded-md border px-2 py-1 text-xs font-semibold ${vinculo === k ? 'border-sinal-500 bg-sinal-500 text-white' : 'border-concreto-300 bg-superficie text-concreto-700'}`}>{v.rotulo}</Link>
            ))}
            {empregadores.length > 1 && (
              <>
                <span className="ml-2 font-semibold text-concreto-600">Empregador:</span>
                <Link href={`/dp/folha-completa?mes=${mes}${vinculo ? `&vinculo=${vinculo}` : ''}`} className={`rounded-md border px-2 py-1 text-xs font-semibold ${!empregador ? 'border-sinal-500 bg-sinal-500 text-white' : 'border-concreto-300 bg-superficie text-concreto-700'}`}>Todos</Link>
                {empregadores.map((e) => (
                  <Link key={e} href={`/dp/folha-completa?mes=${mes}${vinculo ? `&vinculo=${vinculo}` : ''}&empregador=${encodeURIComponent(e)}`} className={`rounded-md border px-2 py-1 text-xs font-semibold ${empregador === e ? 'border-sinal-500 bg-sinal-500 text-white' : 'border-concreto-300 bg-superficie text-concreto-700'}`}>{e}</Link>
                ))}
              </>
            )}
          </div>

          <Cartao titulo={`Folha de ${nomeMes(mes)} — ${linhas.length} linha(s)`}
            acoes={<BaixarCSV nome={`folha-${mes}`} cabecalho={csvCab} linhas={csv} />}>
            <div className="overflow-x-auto">
              <table className="tabela whitespace-nowrap text-sm">
                <thead><tr>
                  <th>Funcionário</th>
                  <th>Vínculo</th>
                  <th>Empregador</th>
                  <th>Obra</th>
                  <th className="text-right">Salário</th>
                  <th className="text-right">HE 70%</th>
                  <th className="text-right">HE 100%</th>
                  <th className="text-right">Adic. not.</th>
                  <th className="text-right">Faltas</th>
                  <th className="text-right">Alimentação</th>
                  <th className="text-right">Bruto</th>
                  <th className="text-right">INSS</th>
                  <th className="text-right">Líquido</th>
                  <th className="text-right">Adto 20</th>
                  <th className="text-right">Saldo 05</th>
                  <th className="text-right">Retro</th>
                </tr></thead>
                <tbody>
                  {linhas.map((l) => (
                    <tr key={l.id}>
                      <td><Link className="link" href={`/cadastros/funcionarios/${l.funcionario_id}`}>{l.funcionario_nome}</Link></td>
                      <td><Selo cor={VINCULOS[l.tipo_vinculo].cor}>{VINCULOS[l.tipo_vinculo].rotulo}</Selo></td>
                      <td className="text-xs text-concreto-600">{l.empregador_nome ?? '—'}</td>
                      <td className="text-xs text-concreto-600">{l.obra_codigo ?? '—'}</td>
                      <td className="text-right font-mono">{reais(l.salario_base)}</td>
                      <td className="text-right font-mono">{l.horas_extras_util_valor ? reais(l.horas_extras_util_valor) : '—'}</td>
                      <td className="text-right font-mono">{l.horas_extras_100_valor ? reais(l.horas_extras_100_valor) : '—'}</td>
                      <td className="text-right font-mono">{l.adic_noturno_valor ? reais(l.adic_noturno_valor) : '—'}</td>
                      <td className="text-right font-mono text-atraso-700">{l.faltas_dias || '—'}</td>
                      <td className="text-right font-mono">{l.alimentacao_valor ? reais(l.alimentacao_valor) : '—'}</td>
                      <td className="text-right font-mono">{reais(l.bruto)}</td>
                      <td className="text-right font-mono text-atraso-700">{l.inss ? `−${reais(l.inss)}` : '—'}</td>
                      <td className="text-right font-mono font-bold text-ok-700">{reais(l.liquido_estimado)}</td>
                      <td className="text-right font-mono text-atencao-700">{l.adto_valor ? reais(l.adto_valor) : '—'}</td>
                      <td className="text-right font-mono text-sinal-700">{l.saldo_valor ? reais(l.saldo_valor) : '—'}</td>
                      <td className="text-right font-mono text-atraso-700">{l.retroativo_valor ? reais(l.retroativo_valor) : '—'}</td>
                    </tr>
                  ))}
                </tbody>
                <tfoot><tr className="font-semibold">
                  <td colSpan={4}>Total ({linhas.length} pessoas)</td>
                  <td></td>
                  <td></td>
                  <td></td>
                  <td></td>
                  <td></td>
                  <td></td>
                  <td className="text-right font-mono">{reais(totBruto)}</td>
                  <td className="text-right font-mono text-atraso-700">−{reais(totInss)}</td>
                  <td className="text-right font-mono text-ok-700">{reais(totLiq)}</td>
                  <td className="text-right font-mono text-atencao-700">{reais(totAdto)}</td>
                  <td className="text-right font-mono text-sinal-700">{reais(totSaldo)}</td>
                  <td className="text-right font-mono text-atraso-700">{reais(totRetro)}</td>
                </tr></tfoot>
              </table>
            </div>
          </Cartao>
        </>
      )}
    </>
  );
}
