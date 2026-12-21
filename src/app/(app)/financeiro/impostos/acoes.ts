'use server';

import { revalidatePath } from 'next/cache';
import { criarClienteServidor } from '@/lib/supabase/server';
import { mensagemErro } from '@/lib/acoes';

type EstadoAcao = { ok?: string; erro?: string };
const txt = (f: FormData, k: string) => (f.get(k) ?? '').toString().trim();
const num = (f: FormData, k: string) => { const v = txt(f, k).replace(/\./g, '').replace(',', '.'); return v ? Number(v) : NaN; };

export async function registrarImposto(_: EstadoAcao, f: FormData): Promise<EstadoAcao> {
  const supabase = await criarClienteServidor();
  const tipo = txt(f, 'tipo');
  const competencia = txt(f, 'competencia');
  const vencimento = txt(f, 'vencimento');
  const valor = num(f, 'valor');
  if (!tipo || !competencia || !vencimento) return { erro: 'Preencha tipo, competência e vencimento.' };
  if (!(valor > 0)) return { erro: 'Valor inválido.' };
  const { error } = await supabase.from('impostos').insert({
    tipo, competencia: `${competencia}-01`, vencimento, valor,
    numero_documento: txt(f, 'numero_documento') || null,
    guia_caminho: txt(f, 'guia_caminho') || null,
    observacoes: txt(f, 'observacoes') || null,
  });
  if (error) return { erro: mensagemErro(error) };
  revalidatePath('/financeiro/impostos');
  return { ok: 'Imposto lançado.' };
}

export async function marcarImpostoPago(_: EstadoAcao, f: FormData): Promise<EstadoAcao> {
  const supabase = await criarClienteServidor();
  const id = txt(f, 'id'), pago_em = txt(f, 'pago_em');
  if (!id || !pago_em) return { erro: 'Dados inválidos.' };
  const valor_pago_s = txt(f, 'valor_pago');
  const valor_pago = valor_pago_s ? num(f, 'valor_pago') : null;
  const { error } = await supabase.from('impostos').update({
    status: 'pago', pago_em, valor_pago, comprovante_caminho: txt(f, 'comprovante_caminho') || null,
    atualizado_em: new Date().toISOString(),
  }).eq('id', id);
  if (error) return { erro: mensagemErro(error) };
  revalidatePath('/financeiro/impostos');
  return { ok: 'Imposto marcado como pago.' };
}

export async function reabrirImposto(_: EstadoAcao, f: FormData): Promise<EstadoAcao> {
  const supabase = await criarClienteServidor();
  const id = txt(f, 'id');
  const { error } = await supabase.from('impostos').update({ status: 'a_pagar', pago_em: null, valor_pago: null, atualizado_em: new Date().toISOString() }).eq('id', id);
  if (error) return { erro: mensagemErro(error) };
  revalidatePath('/financeiro/impostos');
  return { ok: 'Voltou para a pagar.' };
}

export async function cancelarImposto(_: EstadoAcao, f: FormData): Promise<EstadoAcao> {
  const supabase = await criarClienteServidor();
  const id = txt(f, 'id'), motivo = txt(f, 'motivo');
  const { error } = await supabase.from('impostos').update({ status: 'cancelado', motivo_cancelamento: motivo || null, atualizado_em: new Date().toISOString() }).eq('id', id);
  if (error) return { erro: mensagemErro(error) };
  revalidatePath('/financeiro/impostos');
  return { ok: 'Imposto cancelado.' };
}

export async function anexarGuiaImposto(c: Record<string, string | null>): Promise<EstadoAcao> {
  const supabase = await criarClienteServidor();
  if (!c.id || !c.caminho) return { erro: 'Arquivo inválido.' };
  const { error } = await supabase.from('impostos').update({ guia_caminho: c.caminho, atualizado_em: new Date().toISOString() }).eq('id', c.id);
  if (error) return { erro: mensagemErro(error) };
  revalidatePath('/financeiro/impostos');
  return { ok: 'Guia anexada.' };
}
