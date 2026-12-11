'use server';
import { revalidatePath } from 'next/cache';
import { criarClienteServidor } from '@/lib/supabase/server';
import { mensagemErro } from '@/lib/acoes';

export type SituacaoLote = 'ok' | 'ok24' | 'falta' | 'falta_justificada' | 'atestado' | 'desligado' | 'nada';
// ok24 = vigia dia + noite; desligado = encerra vínculo a partir desta data (não grava ponto)
export type ItemLote = { funcionario_id: string; situacao: SituacaoLote; obs?: string; dias?: number };
export type HorariosLote = {
  entrada: string; saida_almoco: string; volta_almoco: string; largada: string;
  noturno_entrada: string; noturno_saida: string;   // plantão do vigia noturno (a saída é no dia seguinte)
};
export type ResultadoLote = {
  erro?: string; ok?: number; plantao_24h?: number; falta?: number; falta_justificada?: number; atestado?: number;
  desligado?: number; pulados?: { nome: string; motivo: string }[];
};

/** RH lança o dia da equipe de uma vez: OK (4 marcações), falta, falta justificada, atestado ou desligamento. */
export async function lancarPontoLote(data: string, itens: ItemLote[], horarios: HorariosLote): Promise<ResultadoLote> {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(data)) return { erro: 'Data inválida.' };
  const supabase = await criarClienteServidor();

  // Desligamentos: entram pelo cadastro do funcionário (data_demissao).
  // O dia marcado é o ÚLTIMO dia dele — a partir do dia seguinte sai da lista de ativos.
  const desligados = itens.filter((i) => i.situacao === 'desligado');
  let totDesligados = 0;
  const pulados: { nome: string; motivo: string }[] = [];
  if (desligados.length) {
    const ids = desligados.map((d) => d.funcionario_id);
    const { data: funcs } = await supabase.from('funcionarios').select('id, nome, data_demissao, observacoes').in('id', ids);
    for (const d of desligados) {
      const f = (funcs ?? []).find((x) => x.id === d.funcionario_id);
      if (!f) { pulados.push({ nome: '—', motivo: 'funcionário não encontrado' }); continue; }
      if (f.data_demissao) { pulados.push({ nome: f.nome, motivo: `já estava desligado desde ${f.data_demissao}` }); continue; }
      const obs = (d.obs ?? '').trim();
      const obsAnterior = (f.observacoes ?? '').trim();
      const obsNova = (obsAnterior ? obsAnterior + '\n' : '') + `[${data}] Desligado — ${obs || 'sem motivo informado'}`;
      const { error: errUpd } = await supabase.from('funcionarios').update({
        data_demissao: data,
        ativo: false,
        observacoes: obsNova,
      }).eq('id', d.funcionario_id);
      if (errUpd) { pulados.push({ nome: f.nome, motivo: mensagemErro(errUpd) }); continue; }
      totDesligados += 1;
    }
  }

  // Demais situações (OK, falta, atestado...) vão pro RPC normal
  const lista = itens.filter((i) => i.situacao !== 'nada' && i.situacao !== 'desligado');
  let r: ResultadoLote = {};
  if (lista.length) {
    const { data: rpc, error } = await supabase.rpc('ponto_lancar_lote', { p_data: data, p_itens: lista, p_horarios: horarios });
    if (error) return { erro: mensagemErro(error) };
    r = rpc as ResultadoLote;
  }
  if (!lista.length && !desligados.length) return { erro: 'Ninguém foi marcado — escolha OK, falta, falta justificada, atestado ou desligado para alguém.' };

  for (const p of ['/dp/ponto', '/dp/ponto/lote', '/dp/espelho', '/dp/atestados', '/dp/horas-extras', '/cadastros/funcionarios']) revalidatePath(p);
  return { ...r, desligado: totDesligados, pulados: [...(r.pulados ?? []), ...pulados] };
}
