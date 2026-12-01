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
  // Admissão a partir desta data = colaborador "novo" na Flash (provavelmente
  // ainda não cadastrado no portal). Primeiro dia da competência ou 15 dias
  // antes dela, o que for mais recente.
  const limiteNovo = primeiroDiaComp
    ? new Date(new Date(primeiroDiaComp).getTime() - 15 * 86400000).toISOString().slice(0, 10)
    : '';
  const cadNovos = new Map<string, string>(); // func_id → data_admissao (dos novos CAD)
  // Ids das linhas de benefício do pessoal CAD (para marcar a Flash como paga de uma vez).
  const cadLinhasPendentes: number[] = [];
  const cadLinhasPagas: number[] = [];
  for (const l of linhas) {
    const f = l.funcionarios; if (!f) continue;
    if (!f.ativo && f.data_demissao && primeiroDiaComp && f.data_demissao < primeiroDiaComp) continue;
    // Vai para Flash só se o empregador tem CNPJ E o funcionário não está marcado para pagar pelo C6.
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
      // Se o funcionário foi marcado "beneficio_pelo_c6", o Pix vai direto pra ele, não pra empresa.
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
  // Total pago do pessoal CAD: soma do valor_total das linhas cuja pago_em está setada
  const totCadPago = linhas
    .filter((l) => l.pago_em && l.funcionarios?.empregadores?.cnpj && !l.funcionarios?.beneficio_pelo_c6)
    .reduce((s, l) => s + Number(l.valor_total), 0);
  const totCadPendente = Math.round((totCad - totCadPago) * 100) / 100;
  const cadTudoPago = cadLinhasPendentes.length === 0 && cadLinhasPagas.length > 0;
  const totSep = separados.reduce((s, l) => s + l.alim + l.pass, 0);
  const totSepPago = separados.filter((s) => !s.linhasIds.length).reduce((s, l) => s + l.alim + l.pass, 0);
  const totSepPendente = Math.round((totSep - totSepPago) * 100) / 100;
  // Ids agregados para o botão em massa dos separados. Divide por destino (empresa / funcionário),
  // porque beneficio_marcar_pago precisa saber para quem o Pix foi.
  const sepPendentesEmp: number[] = []; const sepPendentesFunc: number[] = [];
  const sepPagasEmp: number[] = []; const sepPagasFunc: number[] = [];
  for (const s of separados) {
    (s.viaEmpresa ? sepPendentesEmp : sepPendentesFunc).push(...s.linhasIds);
    (s.viaEmpresa ? sepPagasEmp : sepPagasFunc).push(...s.linhasPagasIds);
  }
  const sepTudoPago = sepPendentesEmp.length + sepPendentesFunc.length === 0 && sepPagasEmp.length + sepPagasFunc.length > 0;

  // data em que a Flash / C6 foi marcada como paga (pega a mais recente das linhas pagas)
  const dataPagoCad = linhas
    .filter((l) => l.pago_em && l.funcionarios?.empregadores?.cnpj && !l.funcionarios?.beneficio_pelo_c6)
    .map((l) => l.pago_em!).sort().at(-1);
  const dataPagoSep = linhas
    .filter((l) => l.pago_em && (!l.funcionarios?.empregadores?.cnpj || l.funcionarios?.beneficio_pelo_c6))
    .map((l) => l.pago_em!).sort().at(-1);
  const dataBR = (iso: string) => { const d = new Date(iso); return `${String(d.getDate()).padStart(2,'0')}/${String(d.getMonth()+1).padStart(2,'0')}`; };

  const subaba = (ativo: boolean) => `whitespace-nowrap rounded-full px-3.5 py-1.5 text-sm font-semibold ${ativo ? 'bg-concreto-900 text-white' : 'text-concreto-600 hover:bg-concreto-100'}`;
  const chip = (ativo: boolean) => `rounded-full px-3.5 py-1.5 text-sm font-semibold ${ativo ? 'bg-concreto-900 text-white shadow-sm' : 'text-concreto-600 hover:bg-concreto-100 hover:text-concreto-900'}`;

  return (
    <>
      <Cabecalho titulo="Benefícios — Lançamento Flash" sub="Pessoal da CAD vai na planilha Flash. Terceirizados, parceiras e CAD-PJ vão pelo C6, 1 por 1." />
      <AbasDP atual="benef" />
      <div className="mb-4 flex flex-wrap gap-2">
        <Link href={`/dp/beneficios?mes=${mes}`} className={subaba(false)}>Por obra / Pix</Link>
        <Link href={`/dp/beneficios/flash?mes=${mes}`} className={subaba(true)}>Flash (lançar dias)</Link>
      </div>

      {(comps ?? []).length > 0 && (
        <div className="mb-5 flex flex-wrap gap-2">
          {(comps ?? []).map((c) => (
            <Link key={c.id} href={`/dp/beneficios/flash?mes=${c.competencia.slice(0, 7)}`} className={`${chip(c.competencia.slice(0, 7) === mes)} capitalize`}>
              {nomeMes(c.competencia.slice(0, 7))}{c.status === 'fechada' && ' 🔒'}</Link>))}
        </div>)}

      {linhasErr && (
        <div className="mb-4 rounded-md border border-atraso-200 bg-atraso-50 px-4 py-3 text-sm text-atraso-800">
          <b>Erro ao carregar os benefícios:</b> {linhasErr.message}. Tente recarregar a página (Ctrl+Shift+R).
        </div>)}
      {!comp ? <Vazio>Nenhuma competência de benefícios. Crie o mês na aba “Por obra / Pix”.</Vazio>
        : (pessoasCad.length + separados.length) === 0 ? <Vazio>{linhasErr ? 'Não foi possível carregar os benefícios — veja o erro acima.' : 'Nenhum funcionário com benefício nesta competência.'}</Vazio>
        : (<>
          {/* Painel de status compacto no topo */}
          <div className="mb-5 grid grid-cols-1 gap-3 sm:grid-cols-2">
            {pessoasCad.length > 0 && (
              <div className={`rounded-xl border p-4 ${cadTudoPago ? 'border-ok-200 bg-ok-50/50' : 'border-concreto-200 bg-superficie'}`}>
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <div className="text-xs font-semibold uppercase tracking-wide text-concreto-500">Flash — Pessoal CAD</div>
                    <div className="mt-1 font-mono text-2xl font-bold text-concreto-900">{reais(totCad)}</div>
                    <div className="text-xs text-concreto-500">{pessoasCad.length} pessoa(s)</div>
                  </div>
                  <div className="text-right">
                    {cadTudoPago
                      ? <span className="inline-flex items-center gap-1 rounded-full bg-ok-500/10 px-2.5 py-1 text-xs font-semibold text-ok-700">✓ pago{dataPagoCad ? ` em ${dataBR(dataPagoCad)}` : ''}</span>
                      : totCadPendente < totCad
                        ? <span className="inline-flex items-center gap-1 rounded-full bg-atencao-100 px-2.5 py-1 text-xs font-semibold text-atencao-800">a pagar {reais(totCadPendente)}</span>
                        : <span className="inline-flex items-center gap-1 rounded-full bg-concreto-100 px-2.5 py-1 text-xs font-semibold text-concreto-600">a pagar</span>}
                  </div>
                </div>
              </div>)}
            {separados.length > 0 && (
              <div className={`rounded-xl border p-4 ${sepTudoPago ? 'border-ok-200 bg-ok-50/50' : 'border-concreto-200 bg-superficie'}`}>
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <div className="text-xs font-semibold uppercase tracking-wide text-concreto-500">C6 — Separados</div>
                    <div className="mt-1 font-mono text-2xl font-bold text-concreto-900">{reais(totSep)}</div>
                    <div className="text-xs text-concreto-500">{separados.length} pessoa(s)</div>
                  </div>
                  <div className="text-right">
                    {sepTudoPago
                      ? <span className="inline-flex items-center gap-1 rounded-full bg-ok-500/10 px-2.5 py-1 text-xs font-semibold text-ok-700">✓ pago{dataPagoSep ? ` em ${dataBR(dataPagoSep)}` : ''}</span>
                      : totSepPendente < totSep
                        ? <span className="inline-flex items-center gap-1 rounded-full bg-atencao-100 px-2.5 py-1 text-xs font-semibold text-atencao-800">a pagar {reais(totSepPendente)}</span>
                        : <span className="inline-flex items-center gap-1 rounded-full bg-concreto-100 px-2.5 py-1 text-xs font-semibold text-concreto-600">a pagar</span>}
                  </div>
                </div>
              </div>)}
          </div>

          {/* Cartão 1: Pessoal da CAD → planilha Flash */}
          {pessoasCad.length > 0 && (
            <Cartao titulo="Pessoal CAD — vai pela Flash" className="mb-5"
              acoes={<div className="flex flex-wrap items-center gap-2 text-sm">
                {!editavel && <Selo cor="bg-concreto-100 text-concreto-600">{comp.status === 'fechada' ? 'Fechada' : 'Somente leitura'}</Selo>}
                {semCpf > 0 && <Selo cor="bg-atencao-100 text-atencao-800">{semCpf} sem CPF</Selo>}
                <a href={`/dp/beneficios/flash/export?mes=${mes}`} className="rounded-md bg-concreto-900 px-3 py-1.5 font-semibold text-white">⬇ Planilha Flash</a>
                {cadLinhasPendentes.length > 0 ? (
                  <FormAcao acao={marcarPagoBeneficio}>
                    <input type="hidden" name="linhas" value={cadLinhasPendentes.join(',')} />
                    <input type="hidden" name="pago" value="1" />
                    <input type="hidden" name="para" value="funcionario" />
                    <Botao variante="sucesso" className="h-auto px-3 py-1.5 text-sm">✓ Flash paga</Botao>
                  </FormAcao>
                ) : cadTudoPago ? (
                  <FormAcao acao={marcarPagoBeneficio}>
                    <input type="hidden" name="linhas" value={cadLinhasPagas.join(',')} />
                    <input type="hidden" name="pago" value="0" />
                    <Botao variante="secundario" className="h-auto px-3 py-1.5 text-sm">↩ desfazer baixa</Botao>
                  </FormAcao>
                ) : null}</div>}>
              {!cadTudoPago && cadNovos.size > 0 && (
                <div className="mb-3 rounded-md border border-atencao-200 bg-atencao-50 px-3 py-2 text-sm text-atencao-800">
                  <b>⚠ Antes de subir a planilha:</b> cadastre {cadNovos.size === 1 ? 'este colaborador recém-admitido' : 'estes colaboradores recém-admitidos'} no portal da Flash (senão a planilha é rejeitada com &quot;colaborador não encontrado&quot;):
                  <ul className="mt-1 list-inside list-disc">
                    {pessoasCad.filter((p) => cadNovos.has(p.func_id)).sort((a, b) => a.nome.localeCompare(b.nome)).map((p) => {
                      const dt = cadNovos.get(p.func_id)!; const [a, m, d] = dt.split('-');
                      return <li key={p.func_id}><b>{p.nome}</b> — CPF {p.cpf ?? '(sem CPF)'} — admitido em {d}/{m}/{a}</li>;
                    })}
                  </ul>
                </div>)}
              <GradeFlash competenciaId={comp.id} editavel={!!editavel} pessoas={pessoasCad} />
            </Cartao>)}

          {/* Cartão 2: Separados → C6 */}
          {separados.length > 0 && (
            <Cartao titulo="Separados — vão pelo C6 (Pix)" className="mb-5"
              acoes={<div className="flex flex-wrap items-center gap-2 text-sm">
                <a href={`/dp/beneficios/c6?mes=${mes}&data=${hojeISO()}&escopo=separados`} className="rounded-md bg-concreto-900 px-3 py-1.5 font-semibold text-white">⬇ Planilha C6 (Pix)</a>
                {sepPendentesEmp.length + sepPendentesFunc.length > 0 ? (
                  <FormAcao acao={marcarExportadosPagos}>
                    <input type="hidden" name="linhas_emp" value={sepPendentesEmp.join(',')} />
                    <input type="hidden" name="linhas_func" value={sepPendentesFunc.join(',')} />
                    <Botao variante="sucesso" className="h-auto px-3 py-1.5 text-sm">✓ C6 pago</Botao>
                  </FormAcao>
                ) : sepTudoPago ? (
                  <FormAcao acao={marcarPagoBeneficio}>
                    <input type="hidden" name="linhas" value={[...sepPagasEmp, ...sepPagasFunc].join(',')} />
                    <input type="hidden" name="pago" value="0" />
                    <Botao variante="secundario" className="h-auto px-3 py-1.5 text-sm">↩ desfazer baixa</Botao>
                  </FormAcao>
                ) : null}</div>}>
              {!sepTudoPago && <p className="mb-4 text-sm text-concreto-600">Terceirizados (IDERES, Fênix), parceiras (A2, Mundial) e CAD-PJ. Suba a planilha no C6 ou use o Pix de cada linha, e depois clique em <b>✓ C6 pago</b> aqui em cima, ou marque linha por linha com <b>✓ já paguei</b>.</p>}
              <PagamentosSeparadosFlash linhas={separados} />
            </Cartao>)}
        </>)}
    </>
  );
}
