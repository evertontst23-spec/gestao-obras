import Link from 'next/link';
import { exigirPapel } from '@/lib/sessao';
import { Cabecalho, Cartao, Selo, Vazio } from '@/components/ui';
import { AbasDP, nomeMes } from '@/components/AbasDP';
import { GradeFlash, type PessoaFlash } from '@/components/GradeFlash';
import { PagamentosSeparadosFlash, type LinhaSeparada } from '@/components/PagamentosSeparadosFlash';
import { hojeISO } from '@/lib/formato';

export const metadata = { title: 'Benefícios — Flash' };

type Linha = { id: number; funcionario_id: string; tipo: string; valor_total: number; valor_pago: number; pago_em: string | null; dias: number; dias_retroativos: number; dias_desconto: number; qtd_dia: number; valor_unitario: number;
  funcionarios: { nome: string; cpf: string | null; pix: string | null; ativo: boolean; data_demissao: string | null; funcoes: { nome: string } | null;
    empregadores: { nome: string; cnpj: string | null; pix: string | null; beneficios_via_empresa: boolean } | null } | null };

export default async function BeneficiosFlash({ searchParams }: { searchParams: Promise<{ mes?: string }> }) {
  const sp = await searchParams;
  const { supabase, perfil } = await exigirPapel('admin', 'rh', 'financeiro');
  const pode = ['admin', 'rh'].includes(perfil.papel);
  const { data: comps } = await supabase.from('beneficio_competencias').select('*').order('competencia', { ascending: false });
  const mes = sp.mes && /^\d{4}-\d{2}$/.test(sp.mes) ? sp.mes : (comps?.[0]?.competencia?.slice(0, 7) ?? '');
  const comp = (comps ?? []).find((c) => c.competencia.slice(0, 7) === mes);
  const { data: linhasRaw } = comp
    ? await supabase.from('beneficio_linhas').select('id, funcionario_id, tipo, valor_total, valor_pago, pago_em, dias, dias_retroativos, dias_desconto, qtd_dia, valor_unitario, funcionarios(nome, cpf, pix, ativo, data_demissao, funcoes(nome), empregadores(nome, cnpj, pix, beneficios_via_empresa))').eq('competencia_id', comp.id)
    : { data: [] };
  const linhas = (linhasRaw ?? []) as unknown as Linha[];

  // consolida por funcionário: 1 linha por pessoa, com alimentação e passagem.
  // Esconde quem foi desligado ANTES do primeiro dia da competência (não trabalhou nesse mês).
  const primeiroDiaComp = comp?.competencia?.slice(0, 10) ?? '';
  const porFunc = new Map<string, PessoaFlash>();
  for (const l of linhas) {
    const f = l.funcionarios; if (!f) continue;
    if (!f.ativo && f.data_demissao && primeiroDiaComp && f.data_demissao < primeiroDiaComp) continue;
    const p = porFunc.get(l.funcionario_id) ?? {
      func_id: l.funcionario_id, nome: f.nome, cpf: f.cpf, cargo: f.funcoes?.nome ?? '', empresa: f.empregadores?.nome ?? '',
      dias: 0, faltas: 0, retroAlim: 0, qtdAlim: 0, unitAlim: 0, retroPass: 0, qtdPass: 0, unitPass: 0,
    };
    p.dias = Math.max(p.dias, Number(l.dias));
    p.faltas = Math.max(p.faltas, Number(l.dias_desconto));
    if (l.tipo === 'alimentacao') { p.retroAlim = Number(l.dias_retroativos); p.qtdAlim = Number(l.qtd_dia); p.unitAlim = Number(l.valor_unitario); }
    if (l.tipo === 'passagem') { p.retroPass = Number(l.dias_retroativos); p.qtdPass = Number(l.qtd_dia); p.unitPass = Number(l.valor_unitario); }
    porFunc.set(l.funcionario_id, p);
  }
  const pessoas = [...porFunc.values()].sort((a, b) => a.nome.localeCompare(b.nome));
  const editavel = pode && comp?.status === 'aberta';
  const semCpf = pessoas.filter((p) => !p.cpf).length;
  // Pagamentos separados: quem fica de fora da Flash por falta de CNPJ do empregador
  // (terceirizados/parceiras — IDERES, Fênix, A2, Mundial, CAD-PJ — paga 1 por 1)
  const sepPorFunc = new Map<string, LinhaSeparada>();
  for (const l of linhas) {
    const f = l.funcionarios; if (!f) continue;
    if (!f.ativo && f.data_demissao && primeiroDiaComp && f.data_demissao < primeiroDiaComp) continue;
    if (f.empregadores?.cnpj) continue; // tem CNPJ → entra na planilha Flash, não aqui
    const s = sepPorFunc.get(l.funcionario_id) ?? {
      func_id: l.funcionario_id, nome: f.nome, empresa: f.empregadores?.nome ?? 'Sem empresa',
      alim: 0, pass: 0, pix: f.pix, pixEmpresa: f.empregadores?.pix ?? null,
      viaEmpresa: !!f.empregadores?.beneficios_via_empresa,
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
  // só mostra quem tem algum valor > 0 e que ainda não foi 100% pago com tudo zerado
  const separados = [...sepPorFunc.values()]
    .filter((s) => s.alim + s.pass > 0)
    .sort((a, b) => a.empresa.localeCompare(b.empresa) || a.nome.localeCompare(b.nome));
  // consolida: se todas as linhas estiverem pagas, não resta nada pra pagar (pagoEm reflete isso)
  for (const s of separados) if (!s.linhasIds.length && s.linhasPagasIds.length) s.pagoEm = s.pagoEm ?? new Date().toISOString();
  const foraFlash = separados.length;

  const subaba = (ativo: boolean) => `whitespace-nowrap rounded-full px-3.5 py-1.5 text-sm font-semibold ${ativo ? 'bg-concreto-900 text-white' : 'text-concreto-600 hover:bg-concreto-100'}`;
  const chip = (ativo: boolean) => `rounded-full px-3.5 py-1.5 text-sm font-semibold ${ativo ? 'bg-concreto-900 text-white shadow-sm' : 'text-concreto-600 hover:bg-concreto-100 hover:text-concreto-900'}`;

  return (
    <>
      <Cabecalho titulo="Benefícios — Lançamento Flash" sub="Uma linha por funcionário: digite os dias, as faltas já vêm preenchidas, e o total de alimentação e passagem sai pronto para lançar na Flash." />
      <AbasDP atual="benef" />
      <div className="mb-4 flex flex-wrap gap-2">
        <Link href={`/dp/beneficios?mes=${mes}`} className={subaba(false)}>Por obra / Pix</Link>
        <Link href={`/dp/beneficios/flash?mes=${mes}`} className={subaba(true)}>Flash (lançar dias)</Link>
      </div>

      {(comps ?? []).length > 0 && (
        <div className="mb-4 flex flex-wrap gap-2">
          {(comps ?? []).map((c) => (
            <Link key={c.id} href={`/dp/beneficios/flash?mes=${c.competencia.slice(0, 7)}`} className={`${chip(c.competencia.slice(0, 7) === mes)} capitalize`}>
              {nomeMes(c.competencia.slice(0, 7))}{c.status === 'fechada' && ' 🔒'}</Link>))}
        </div>)}

      {!comp ? <Vazio>Nenhuma competência de benefícios. Crie o mês na aba “Por obra / Pix”.</Vazio>
        : !pessoas.length ? <Vazio>Nenhum funcionário com benefício nesta competência.</Vazio>
        : (
          <Cartao titulo={`${nomeMes(mes)} — ${pessoas.length} funcionário(s)`} className="mb-5"
            acoes={<div className="flex flex-wrap items-center gap-2 text-sm">{!editavel && <Selo cor="bg-concreto-100 text-concreto-600">{comp.status === 'fechada' ? 'Fechada' : 'Somente leitura'}</Selo>}
              {semCpf > 0 && <Selo cor="bg-atencao-100 text-atencao-800">{semCpf} sem CPF</Selo>}
              {foraFlash > 0 && <Selo cor="bg-concreto-100 text-concreto-700">{foraFlash} fora da Flash (sem CNPJ)</Selo>}
              <a href={`/dp/beneficios/flash/export?mes=${mes}`} className="rounded-md bg-concreto-900 px-3 py-1.5 font-semibold text-white">⬇ Planilha Flash</a>
              <a href={`/dp/beneficios/c6?mes=${mes}&data=${hojeISO()}`} className="rounded-md border border-concreto-300 px-3 py-1.5 font-semibold text-concreto-700 hover:bg-concreto-50">⬇ Planilha C6 (Pix)</a></div>}>
            <GradeFlash competenciaId={comp.id} editavel={!!editavel} pessoas={pessoas} />
            <p className="mt-3 text-xs text-concreto-500">Total = (dias + retroativo − faltas) × valor por dia, para alimentação e passagem. A <b>Planilha Flash</b> sai no modelo de pedido deles (CNPJ, Nome, CPF, Alimentação, Mobilidade) só com quem é da CAD (tem CNPJ do empregador e CPF). Terceirizados (IDERES, Fênix), parceiras (A2, Mundial) e CAD-PJ aparecem no quadro abaixo para pagar 1 por 1. A <b>Planilha C6</b> gera o Pix em massa de quem tem chave.</p>
          </Cartao>)}

      {separados.length > 0 && (
        <Cartao titulo={`Pagamentos separados — ${separados.length} pessoa(s)`} className="mb-5">
          <p className="mb-4 text-sm text-concreto-600">Fora da Flash: terceirizados (IDERES, Fênix), parceiras (A2, Mundial) e CAD-PJ. Pague 1 por 1 (Pix no banco ou no próprio C6) e clique em <b>✓ já paguei</b> em cada linha.</p>
          <PagamentosSeparadosFlash linhas={separados} />
        </Cartao>)}
    </>
  );
}
