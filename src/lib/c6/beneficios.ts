import 'server-only';
import { chaveC6 } from './planilha';

type SB = { from: (t: string) => any }; // eslint-disable-line @typescript-eslint/no-explicit-any
export type Recebedor = { tipo: 'empresa' | 'funcionario'; id: string; nome: string; pixOriginal: string | null; chave: string | null; tipoChave: string | null;
  valor: number; pessoas: string[]; linhas: number[] };

const nomeMes = (m: string) => new Date(`${m}-01T12:00:00`).toLocaleDateString('pt-BR', { month: 'short', year: 'numeric' }).replace('.', '').replace(' de ', '/');

/** Quem recebe os benefícios do mês: empresas que repassam (um Pix por empresa) e equipe própria (um Pix por pessoa). Só o que ainda não foi pago.
 *  Com `foraFlashApenas`, traz SÓ quem fica fora da planilha Flash (empregador sem CNPJ): terceirizados, parceiras e CAD-PJ. */
export async function recebedoresBeneficios(supabase: SB, mes: string, incluirPagos = false, foraFlashApenas = false, compId?: string) {
  // Com compId usa exatamente essa tanda (um mês pode ter mais de uma). Sem ele, cai na tanda de dia 01 do mês (comportamento antigo).
  const { data: comp } = compId
    ? await supabase.from('beneficio_competencias').select('id, competencia, status').eq('id', compId).maybeSingle()
    : await supabase.from('beneficio_competencias').select('id, competencia, status').eq('competencia', `${mes}-01`).maybeSingle();
  if (!comp) return { comp: null, recebedores: [] as Recebedor[], rotulo: nomeMes(mes) };
  const primeiroDiaComp = comp.competencia?.slice(0, 10) ?? '';
  const { data } = await supabase.from('beneficio_linhas')
    .select('id, funcionario_id, valor_total, valor_pago, pago_em, funcionarios(nome, pix, ativo, data_demissao, beneficio_pelo_c6, empregador_id, empregadores(nome, cnpj, pix, beneficios_via_empresa))')
    .eq('competencia_id', comp.id).gt('valor_total', 0);
  type L = { id: number; funcionario_id: string; valor_total: number; valor_pago: number; pago_em: string | null;
    funcionarios: { nome: string; pix: string | null; ativo: boolean; data_demissao: string | null; beneficio_pelo_c6: boolean; empregador_id: string | null; empregadores: { nome: string; cnpj: string | null; pix: string | null; beneficios_via_empresa: boolean } | null } | null };
  const mapa = new Map<string, Recebedor>();
  for (const l of (data ?? []) as L[]) {
    const pendente = Math.round((Number(l.valor_total) - Number(l.valor_pago ?? 0)) * 100) / 100;
    if (!incluirPagos && pendente <= 0) continue;
    const f = l.funcionarios; const e = f?.empregadores;
    if (f && !f.ativo && f.data_demissao && primeiroDiaComp && f.data_demissao < primeiroDiaComp) continue;
    // Quem está fora da Flash: empregador sem CNPJ OU marcado individualmente com beneficio_pelo_c6.
    const foraDaFlash = !e?.cnpj || !!f?.beneficio_pelo_c6;
    if (foraFlashApenas && !foraDaFlash) continue;
    const viaEmp = !!e?.beneficios_via_empresa && !!f?.empregador_id && !f?.beneficio_pelo_c6;
    const k = viaEmp ? `e:${f!.empregador_id}` : `f:${l.funcionario_id}`;
    if (!mapa.has(k)) {
      const pix = viaEmp ? e!.pix : f?.pix ?? null;
      const ch = pix ? chaveC6(pix) : null;
      mapa.set(k, { tipo: viaEmp ? 'empresa' : 'funcionario', id: viaEmp ? f!.empregador_id! : l.funcionario_id, nome: viaEmp ? e!.nome : f?.nome ?? '',
        pixOriginal: pix, chave: ch && ch.tipo !== 'invalida' ? ch.chave : null, tipoChave: ch?.tipo ?? null, valor: 0, pessoas: [], linhas: [] });
    }
    const r = mapa.get(k)!;
    r.valor = Math.round((r.valor + (incluirPagos ? Number(l.valor_total) : pendente)) * 100) / 100;
    if (f?.nome && !r.pessoas.includes(f.nome)) r.pessoas.push(f.nome);
    r.linhas.push(l.id);
  }
  const recebedores = [...mapa.values()].sort((a, b) => a.tipo.localeCompare(b.tipo) || a.nome.localeCompare(b.nome));
  return { comp, recebedores, rotulo: nomeMes(mes) };
}
