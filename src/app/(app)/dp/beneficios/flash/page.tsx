import Link from 'next/link';
import { exigirPapel } from '@/lib/sessao';
import { Cabecalho, Cartao, Selo, Vazio } from '@/components/ui';
import { AbasDP, nomeMes } from '@/components/AbasDP';
import { Botao, FormAcao } from '@/components/formulario';
import { GradeFlash, type PessoaFlash } from '@/components/GradeFlash';
import { PagamentosSeparadosFlash, type LinhaSeparada } from '@/components/PagamentosSeparadosFlash';
import { reais } from '@/lib/dominio';
import { hojeISO } from '@/lib/formato';
import { marcarExportadosPagos, marcarPagoBeneficio } from '../acoes';

export const metadata = { title: 'Benefícios — Flash' };

type Linha = { id: number; funcionario_id: string; tipo: string; valor_total: number; valor_pago: number; pago_em: string | null; dias: number; dias_retroativos: number; dias_desconto: number; qtd_dia: number; valor_unitario: number;
  funcionarios: { nome: string; cpf: string | null; pix: string | null; data_admissao: string; ativo: boolean; data_demissao: string | null; beneficio_pelo_c6: boolean; funcoes: { nome: string } | null;
    empregadores: { nome: string; cnpj: string | null; pix: string | null; beneficios_via_empresa: boolean } | null } | null };

const totPessoa = (p: PessoaFlash) => {
  const a = Math.max(p.dias + p.retroAlim - p.faltas, 0) * p.qtdAlim * p.unitAlim;
  const t = Math.max(p.dias + p.retroPass - p.faltas, 0) * p.qtdPass * p.unitPass;
  return Math.round((a + t) * 100) / 100;
};
const dataBR = (iso: string) => { const d = new Date(iso); return `${String(d.getDate()).padStart(2,'0')}/${String(d.getMonth()+1).padStart(2,'0')}`; };

export default async function BeneficiosFlash({ searchParams }: { searchParams: Promise<{ mes?: string }> }) {
  const sp = await searchParams;
  const { supabase, perfil } = await exigirPapel('admin', 'rh', 'financeiro');
  const pode = ['admin', 'rh'].includes(perfil.papel);
  const { data: comps } = await supabase.from('beneficio_competencias').select('*').order('competencia', { ascending: false });
  const mes = sp.mes && /^\d{4}-\d{2}$/.test(sp.mes) ? sp.mes : (comps?.[0]?.competencia?.slice(0, 7) ?? '');
  const comp = (comps ?? []).find((c) => c.competencia.slice(0, 7) === mes);
  const { data: linhasRaw, error: linhasErr } = comp
    ? await supabase.from('beneficio_linhas').select('id, funcionario_id, tipo, valor_total, valor_pago, pago_em, dias, dias_retroativos, dias_desconto, qtd_dia, valor_unitario, funcionarios(nome, cpf, pix, data_admissao, ativo, data_demissao, beneficio_pelo_c6, funcoes(nome), empregadores(nome, cnpj, pix, beneficios_via_empresa))').eq('competencia_id', comp.id)
    : { data: [], error: null };
  const linhas = (linhasRaw ?? []) as unknown as Linha[];

  // Divide em dois grupos: pessoalCad (tem CNPJ) e separados (não tem).
  const primeiroDiaComp = comp?.competencia?.slice(0, 10) ?? '';
  const cadPorFunc = new Map<string, PessoaFlash>();
  const sepPorFunc = new Map<string, LinhaSeparada>();
  const limiteNovo = primeiroDiaComp
    ? new Date(new Date(primeiroDiaComp).getTime() - 15 * 86400000).toISOString().slice(0, 10)
    : '';
  const cadNovos = new Map<string, string>();
  const cadLinhasPendentes: number[] = [];
  const cadLinhasPagas: number[] = [];
  for (const l of linhas) {
    const f = l.funcionarios; if (!f) continue;
    if (!f.ativo && f.data_demissao && primeiroDiaComp && f.data_demissao < primeiroDiaComp) continue;
    const temCnpj = !!f.empregadores?.cnpj && !f.beneficio_pelo_c6;
    if (temCnpj) {
      const p = cadPorFunc.get(l.funcionario_id) ?? {
        func_id: l.funcionario_id, nome: f.nome, cpf: f.cpf, cargo: f.funcoes?.nome ?? '', empresa: f.empregadores?.nome ?? '',
        dias: 0, faltas: 0, retroAlim: 0, qtdAlim: 0, unitAlim: 0, retroPass: 0, qtdPass: 0, unitPass: 0,
      };
      p.dias = Math.max(p.dias, Number(l.dias));
      p.faltas = Math.max(p.faltas, Number(l.dias_desconto));
      if (l.tipo === 'alimentacao') { p.retroAlim = Number(l.dias_retroativos); p.qtdAlim = Number(l.qtd_dia); p.unitAlim = Number(l.valor_unitario); }
      if (l.tipo === 'passagem') { p.retroPass = Number(l.dias_retroativos); p.qtdPass = Number(l.qtd_dia); p.unitPass = Number(l.valor_unitario); }
      cadPorFunc.set(l.funcionario_id, p);
      if (limiteNovo && f.data_admissao && f.data_admissao >= limiteNovo) cadNovos.set(l.funcionario_id, f.data_admissao);
      if (Number(l.valor_total) > 0) {
        if (l.pago_em) cadLinhasPagas.push(l.id); else cadLinhasPendentes.push(l.id);
      }
    } else {
      const viaEmp = !!f.empregadores?.beneficios_via_empresa && !f.beneficio_pelo_c6;
      const s = sepPorFunc.get(l.funcionario_id) ?? {
        func_id: l.funcionario_id, nome: f.nome, empresa: f.empregadores?.nome ?? 'Sem empresa',
        alim: 0, pass: 0, pix: f.pix, pixEmpresa: f.empregadores?.pix ?? null,
        viaEmpresa: viaEmp,
        linhasIds: [], linhasPagasIds: [], pagoEm: null,
      };
      if (l.tipo === 'alimentacao') s.alim = Math.round((s.alim + Number(l.valor_total)) * 100) / 100;
      if (l.tipo === 'passagem') s.pass = Math.round((s.pass + Number(l.valor_total)) * 100) / 100;
      if (Number(l.valor_total) > 0) {
        if (l.pago_em) { s.linhasPagasIds.push(l.id); s.pagoEm = s.pagoEm ?? l.pago_em; }
        else s.linhasIds.push(l.id);
      }
      sepPorFunc.set(l.funcionario_id, s);
    }
  }

  const pessoasCad = [...cadPorFunc.values()].sort((a, b) => a.nome.localeCompare(b.nome));
  const separados = [...sepPorFunc.values()]
    .filter((s) => s.alim + s.pass > 0)
    .sort((a, b) => a.empresa.localeCompare(b.empresa) || a.nome.localeCompare(b.nome));
  for (const s of separados) if (!s.linhasIds.length && s.linhasPagasIds.length) s.pagoEm = s.pagoEm ?? new Date().toISOString();

  const editavel = pode && comp?.status === 'aberta';
  const semCpf = pessoasCad.filter((p) => !p.cpf).length;
  const totCad = pessoasCad.reduce((s, p) => s + totPessoa(p), 0);
  const totCadPago = linhas
    .filter((l) => l.pago_em && l.funcionarios?.empregadores?.cnpj && !l.funcionarios?.beneficio_pelo_c6)
    .reduce((s, l) => s + Number(l.valor_total), 0);
  const totCadPendente = Math.round((totCad - totCadPago) * 100) / 100;
  const cadTudoPago = cadLinhasPendentes.length === 0 && cadLinhasPagas.length > 0;
  const totSep = separados.reduce((s, l) => s + l.alim + l.pass, 0);
  const totSepPago = separados.filter((s) => !s.linhasIds.length).reduce((s, l) => s + l.alim + l.pass, 0);
  const totSepPendente = Math.round((totSep - totSepPago) * 100) / 100;
  const sepPendentesEmp: number[] = []; const sepPendentesFunc: number[] = [];
  const sepPagasEmp: number[] = []; const sepPagasFunc: number[] = [];
  for (const s of separados) {
    (s.viaEmpresa ? sepPendentesEmp : sepPendentesFunc).push(...s.linhasIds);
    (s.viaEmpresa ? sepPagasEmp : sepPagasFunc).push(...s.linhasPagasIds);
  }
  const sepTudoPago = sepPendentesEmp.length + sepPendentesFunc.length === 0 && sepPagasEmp.length + sepPagasFunc.length > 0;
  const dataPagoCad = linhas
    .filter((l) => l.pago_em && l.funcionarios?.empregadores?.cnpj && !l.funcionarios?.beneficio_pelo_c6)
    .map((l) => l.pago_em!).sort().at(-1);
  const dataPagoSep = linhas
    .filter((l) => l.pago_em && (!l.funcionarios?.empregadores?.cnpj || l.funcionarios?.beneficio_pelo_c6))
    .map((l) => l.pago_em!).sort().at(-1);

  const Status = ({ pago, pendente, dataPago }: { pago: boolean; pendente: number; dataPago?: string }) => pago
    ? <span className="inline-flex items-center gap-1 rounded-full bg-ok-500/10 px-2.5 py-0.5 text-xs font-semibold text-ok-700">✓ pago{dataPago ? ` ${dataBR(dataPago)}` : ''}</span>
    : <span className="inline-flex items-center gap-1 rounded-full bg-atencao-100 px-2.5 py-0.5 text-xs font-semibold text-atencao-800">a pagar {reais(pendente)}</span>;

  return (
    <>
      <Cabecalho titulo="Benefícios" sub="Pessoal da CAD → planilha Flash · Terceirizados e parceiras → Pix no C6" />
      <AbasDP atual="benef" />

      {/* Barra única com sub-aba + seletor de mês */}
      <div className="mb-5 flex flex-wrap items-center gap-2 border-b border-concreto-200 pb-3">
        <Link href={`/dp/beneficios?mes=${mes}`} className="rounded-md px-3 py-1.5 text-sm font-semibold text-concreto-500 hover:bg-concreto-100">Por obra / Pix</Link>
        <Link href={`/dp/beneficios/flash?mes=${mes}`} className="rounded-md bg-concreto-900 px-3 py-1.5 text-sm font-semibold text-white">Flash (lançar dias)</Link>
        {(comps ?? []).length > 0 && (
          <div className="ml-auto flex flex-wrap items-center gap-1">
            <span className="mr-1 text-xs text-concreto-500">Mês:</span>
            {(comps ?? []).map((c) => {
              const ativo = c.competencia.slice(0, 7) === mes;
              return <Link key={c.id} href={`/dp/beneficios/flash?mes=${c.competencia.slice(0, 7)}`}
                className={`rounded-md px-2.5 py-1 text-xs font-semibold capitalize ${ativo ? 'bg-concreto-900 text-white' : 'text-concreto-600 hover:bg-concreto-100'}`}>
                {nomeMes(c.competencia.slice(0, 7))}{c.status === 'fechada' ? ' 🔒' : ''}</Link>;
            })}
          </div>)}
      </div>

      {linhasErr && (
        <div className="mb-4 rounded-md border border-atraso-200 bg-atraso-50 px-4 py-3 text-sm text-atraso-800">
          <b>Erro:</b> {linhasErr.message}
        </div>)}

      {!comp ? <Vazio>Nenhuma competência de benefícios. Crie o mês na aba “Por obra / Pix”.</Vazio>
        : (pessoasCad.length + separados.length) === 0 ? <Vazio>Nenhum funcionário com benefício nesta competência.</Vazio>
        : (<div className="space-y-6">
          {/* ===== Flash (CAD) ===== */}
          {pessoasCad.length > 0 && (
            <section>
              <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
                <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
                  <h2 className="text-lg font-semibold text-concreto-900">Flash · CAD</h2>
                  <span className="text-sm text-concreto-500">{pessoasCad.length} pessoa(s) · <b className="font-mono text-concreto-800">{reais(totCad)}</b></span>
                  <Status pago={cadTudoPago} pendente={totCadPendente} dataPago={dataPagoCad} />
                  {semCpf > 0 && <Selo cor="bg-atencao-100 text-atencao-800">{semCpf} sem CPF</Selo>}
                  {!editavel && <Selo cor="bg-concreto-100 text-concreto-600">{comp.status === 'fechada' ? 'Fechada' : 'Leitura'}</Selo>}
                </div>
                <div className="flex flex-wrap gap-2">
                  <a href={`/dp/beneficios/flash/export?comp=${comp.id}`} className="rounded-md bg-concreto-900 px-3 py-1.5 text-sm font-semibold text-white">⬇ Baixar planilha</a>
                  {cadLinhasPendentes.length > 0 ? (
                    <FormAcao acao={marcarPagoBeneficio}>
                      <input type="hidden" name="linhas" value={cadLinhasPendentes.join(',')} />
                      <input type="hidden" name="pago" value="1" />
                      <input type="hidden" name="para" value="funcionario" />
                      <Botao variante="sucesso" className="h-auto px-3 py-1.5 text-sm">✓ Marcar como pago</Botao>
                    </FormAcao>
                  ) : cadTudoPago ? (
                    <FormAcao acao={marcarPagoBeneficio}>
                      <input type="hidden" name="linhas" value={cadLinhasPagas.join(',')} />
                      <input type="hidden" name="pago" value="0" />
                      <Botao variante="secundario" className="h-auto px-3 py-1.5 text-sm">↩ desfazer</Botao>
                    </FormAcao>
                  ) : null}
                </div>
              </div>
              {!cadTudoPago && cadNovos.size > 0 && (
                <details className="mb-3 rounded-md border border-atencao-200 bg-atencao-50 text-sm text-atencao-800">
                  <summary className="cursor-pointer px-3 py-2 font-semibold">⚠ {cadNovos.size} colaborador(es) recém-admitido(s) — cadastrar no portal da Flash antes de subir a planilha</summary>
                  <ul className="list-inside list-disc px-4 pb-2">
                    {pessoasCad.filter((p) => cadNovos.has(p.func_id)).sort((a, b) => a.nome.localeCompare(b.nome)).map((p) => {
                      const dt = cadNovos.get(p.func_id)!; const [a, m, d] = dt.split('-');
                      return <li key={p.func_id}><b>{p.nome}</b> · CPF {p.cpf ?? '(sem CPF)'} · admitido {d}/{m}/{a}</li>;
                    })}
                  </ul>
                </details>)}
              <GradeFlash competenciaId={comp.id} editavel={!!editavel} pessoas={pessoasCad} />
            </section>)}

          {/* ===== C6 (Separados) ===== */}
          {separados.length > 0 && (
            <section>
              <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
                <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
                  <h2 className="text-lg font-semibold text-concreto-900">C6 · Separados</h2>
                  <span className="text-sm text-concreto-500">{separados.length} pessoa(s) · <b className="font-mono text-concreto-800">{reais(totSep)}</b></span>
                  <Status pago={sepTudoPago} pendente={totSepPendente} dataPago={dataPagoSep} />
                </div>
                <div className="flex flex-wrap gap-2">
                  <a href={`/dp/beneficios/c6?mes=${mes}&comp=${comp.id}&data=${hojeISO()}&escopo=separados`} className="rounded-md bg-concreto-900 px-3 py-1.5 text-sm font-semibold text-white">⬇ Baixar planilha</a>
                  {sepPendentesEmp.length + sepPendentesFunc.length > 0 ? (
                    <FormAcao acao={marcarExportadosPagos}>
                      <input type="hidden" name="linhas_emp" value={sepPendentesEmp.join(',')} />
                      <input type="hidden" name="linhas_func" value={sepPendentesFunc.join(',')} />
                      <Botao variante="sucesso" className="h-auto px-3 py-1.5 text-sm">✓ Marcar como pago</Botao>
                    </FormAcao>
                  ) : sepTudoPago ? (
                    <FormAcao acao={marcarPagoBeneficio}>
                      <input type="hidden" name="linhas" value={[...sepPagasEmp, ...sepPagasFunc].join(',')} />
                      <input type="hidden" name="pago" value="0" />
                      <Botao variante="secundario" className="h-auto px-3 py-1.5 text-sm">↩ desfazer</Botao>
                    </FormAcao>
                  ) : null}
                </div>
              </div>
              <PagamentosSeparadosFlash linhas={separados} />
            </section>)}
        </div>)}
    </>
  );
}
