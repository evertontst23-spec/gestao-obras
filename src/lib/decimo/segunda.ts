import 'server-only';

type SB = { from: (t: string) => any }; // eslint-disable-line @typescript-eslint/no-explicit-any

/** Lote pago da 1ª parcela do 13º/2026 (20/11/2026) — base da 2ª parcela. */
export const LOTE_1A_PARCELA = '0768c435-ba5f-465e-b6b4-233c906090f9';
export const ANO = 2026;

/** Fora da 2ª parcela: desligados em 18/12/2026 — o 13º deles entra na rescisão. */
export const FORA_DA_2A: Record<string, string> = {
  '629969a1-7430-4642-b1cb-7c334330bf36': 'Rodrigo Francisco — desligamento 18/12 (13º na rescisão)',
  '9923a8f4-8a2e-4857-81de-9a7fe75108be': 'Guilherme Vinicius — desligamento 18/12 (13º na rescisão)',
  '8419bd7d-13e5-4e07-a193-5783f91fd8c9': 'Carlos Daniel — desligamento 18/12 (13º na rescisão)',
  '895aa46b-fab3-4f84-8551-54ad21ca51ed': 'Carlos Eduardo — desligamento 19/12 (13º na rescisão)',
  '027f7744-3851-44f8-b2a2-0a8ff76c20c8': 'Gerson — desligamento 18/12 (13º na rescisão)',
  'b591fd23-23a5-43a8-a9ab-ac40786a52d9': 'José da Conceição — desligamento 19/12 (13º na rescisão)',
  '8594843d-afde-4095-bbda-a0c63d4be2bb': 'José Sanildo — desligamento 18/12 (13º na rescisão)',
  'a283a793-a6af-4715-9262-932490164d6b': 'Alexandro — desligamento 19/12 (13º na rescisão)',
};

export type Linha2a = {
  id: string; nome: string; funcao: string | null; vinculo: string; empresa: string | null; pix: string | null;
  admissao: string | null; demissao: string | null;
  base: number;            // salário (ou valor por avo × 12 nas parceiras)
  avos: number;            // avos do ano inteiro (até 31/12 ou desligamento)
  total: number;           // 13º do ano
  pago1: number;           // 1ª parcela já paga
  segunda: number;         // total − 1ª
  regra: string;           // explicação em uma linha
  aguardaEmpresa: boolean; // A2/Mundial: valor vem da empresa — fora da planilha C6 até confirmar
  alerta: string | null;   // algo a conferir
};

const r2 = (v: number) => Math.round(v * 100) / 100;
const br = (v: number) => v.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const dataBr = (d: string) => d.split('-').reverse().join('/');

/** Meses de `ano` com 15 ou mais dias de contrato (mesma regra da 1ª parcela). */
export function avosNoAno(admissao: string | null, demissao: string | null, ano = ANO) {
  const ini = admissao && admissao > `${ano}-01-01` ? admissao : `${ano}-01-01`;
  const fim = demissao && demissao < `${ano}-12-31` ? demissao : `${ano}-12-31`;
  let avos = 0;
  for (let m = 1; m <= 12; m++) {
    const mm = String(m).padStart(2, '0');
    const ultimo = new Date(Date.UTC(ano, m, 0)).getUTCDate();
    const a = ini > `${ano}-${mm}-01` ? ini : `${ano}-${mm}-01`;
    const b = fim < `${ano}-${mm}-${ultimo}` ? fim : `${ano}-${mm}-${ultimo}`;
    if (a > b) continue;
    const dias = (Date.parse(b) - Date.parse(a)) / 86400000 + 1;
    if (dias >= 15) avos++;
  }
  return avos;
}

/** 2ª parcela = 13º do ano (salário ÷ 12 × avos até 31/12) − 1ª parcela paga. Só quem recebeu a 1ª parcela. */
export async function calcularSegundaParcela(supabase: SB): Promise<Linha2a[]> {
  const { data: itens } = await supabase.from('pagamento_itens')
    .select('funcionario_id, valor, descricao, removido')
    .eq('pagamento_id', LOTE_1A_PARCELA);
  const pagos = ((itens ?? []) as { funcionario_id: string; valor: number; descricao: string | null; removido: boolean | null }[])
    .filter((i) => !i.removido && Number(i.valor) > 0 && !FORA_DA_2A[i.funcionario_id]);

  // Contracheques da 2ª parcela enviados pela contabilidade (CLT): o líquido deles é o que se paga
  type CC = { funcionario_id: string; bruto: number; media_horas: number; adiantamento_descontado: number; inss: number; liquido: number; ajuste: number; observacao: string | null };
  const { data: ccData } = await supabase.from('decimo_2a_contracheques').select('funcionario_id, bruto, media_horas, adiantamento_descontado, inss, liquido, ajuste, observacao').eq('ano', ANO);
  const cc = new Map(((ccData ?? []) as CC[]).filter((c) => !FORA_DA_2A[c.funcionario_id]).map((c) => [c.funcionario_id, c]));
  // Só entra quem recebeu a 1ª parcela no sistema; contracheque de quem não está na lista é ignorado
  if (!pagos.length) return [];

  const ids = [...new Set(pagos.map((p) => p.funcionario_id))];
  const { data: funcs } = await supabase.from('v_funcionarios')
    .select('id, nome, funcao_nome, vinculo, empregador_nome, salario_efetivo, data_admissao, data_demissao, pix')
    .in('id', ids);
  const fMap = new Map(((funcs ?? []) as Record<string, any>[]).map((f) => [f.id, f])); // eslint-disable-line @typescript-eslint/no-explicit-any

  const linhas: Linha2a[] = [];
  for (const p of pagos) {
    const f = fMap.get(p.funcionario_id);
    if (!f) continue;
    const pago1 = Number(p.valor);
    const desc = p.descricao ?? '';
    const parceira = f.vinculo === 'clt_parceira';
    let base = Number(f.salario_efetivo ?? 0);
    let avos = avosNoAno(f.data_admissao, f.data_demissao);
    let total: number; let regra: string; let alerta: string | null = null;

    if (parceira) {
      // A2 / Mundial: a 1ª parcela veio informada pela empresa ("N/12 avos"). Valor por avo = 1ª × 2 ÷ N; soma dezembro.
      const n = Number(desc.match(/(\d+)\/12 avos/)?.[1] ?? 0);
      if (n > 0) {
        const porAvo = (pago1 * 2) / n;
        avos = Math.min(12, n + 1);
        base = r2(porAvo * 12);
        total = r2(porAvo * avos);
        regra = `Valor informado pela ${f.empregador_nome}: ${n}/12 na 1ª → ${avos}/12 no ano (R$ ${br(porAvo)} por avo)`;
        alerta = `Estimado pelo valor que a ${f.empregador_nome} informou na 1ª parcela — se a empresa mandar o valor da 2ª, ajustar`;
      } else {
        total = r2((base / 12) * avos);
        regra = `R$ ${br(base)} ÷ 12 × ${avos} avos`;
        alerta = `Sem avos na 1ª parcela — confirmar com a ${f.empregador_nome}`;
      }
    } else {
      total = r2((base / 12) * avos);
      regra = `R$ ${br(base)} ÷ 12 × ${avos} avos (admissão ${f.data_admissao ? dataBr(f.data_admissao) : '—'})`;
      // A 1ª parcela usou outra base salarial? (ex.: salário errado na época) — a 2ª corrige
      const base1 = desc.match(/R\$ ([\d.]+,\d{2}) ÷ 12/)?.[1];
      if (base1) {
        const b1 = Number(base1.replace(/\./g, '').replace(',', '.'));
        if (Math.abs(b1 - base) > 0.01) alerta = `1ª parcela usou salário de R$ ${br(b1)}; a 2ª acerta pela base atual de R$ ${br(base)}`;
      }
      const avos1 = Number(desc.match(/× (\d+) avos/)?.[1] ?? 0);
      const avosAteNov = avosNoAno(f.data_admissao, f.data_demissao && f.data_demissao < `${ANO}-11-30` ? f.data_demissao : `${ANO}-11-30`);
      if (!alerta && avos1 && avos1 !== avosAteNov) alerta = `1ª parcela contou ${avos1} avo(s) até nov; pela regra dos 15 dias eram ${avosAteNov} — a 2ª acerta a diferença`;
    }
    if (f.data_demissao) alerta = [alerta, `Desligamento em ${dataBr(f.data_demissao)} — conferir se o 13º não entra também na rescisão`].filter(Boolean).join(' · ');

    const c = cc.get(f.id);
    if (c) {
      // Valor oficial: contracheque da contabilidade (13º + médias − 1ª parcela − INSS), mais o ajuste da CAD quando a 1ª descontada difere da paga
      const liq = r2(Number(c.liquido) + Number(c.ajuste));
      linhas.push({
        id: f.id, nome: f.nome, funcao: f.funcao_nome, vinculo: f.vinculo, empresa: f.empregador_nome, pix: f.pix ?? null,
        admissao: f.data_admissao, demissao: f.data_demissao,
        base, avos, total: Number(c.bruto), pago1, segunda: Math.max(0, liq),
        regra: parceira ? `Valor informado pela ${f.empregador_nome}: 2ª parcela R$ ${br(Number(c.liquido))} (1ª paga R$ ${br(pago1)})` : `Contracheque da contabilidade: 13º R$ ${br(Number(c.bruto))}${Number(c.media_horas) > 0 ? ` (inclui média de HE R$ ${br(Number(c.media_horas))})` : ''} − 1ª parcela R$ ${br(Number(c.adiantamento_descontado))} − INSS R$ ${br(Number(c.inss))} = líquido R$ ${br(Number(c.liquido))}`
          + (Number(c.ajuste) ? ` · ajuste CAD R$ ${br(Number(c.ajuste))}` : ''),
        alerta: c.observacao, aguardaEmpresa: false,
      });
      continue;
    }

    linhas.push({
      id: f.id, nome: f.nome, funcao: f.funcao_nome, vinculo: f.vinculo, empresa: f.empregador_nome, pix: f.pix ?? null,
      admissao: f.data_admissao, demissao: f.data_demissao,
      base, avos, total, pago1, segunda: Math.max(0, r2(total - pago1)), regra, alerta, aguardaEmpresa: false,
    });
  }
  return linhas.sort((a, b) => (a.empresa ?? '').localeCompare(b.empresa ?? '') || a.nome.localeCompare(b.nome));
}
