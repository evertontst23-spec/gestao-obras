'use server';
import { revalidatePath } from 'next/cache';
import { exigirPapel } from '@/lib/sessao';
import { type EstadoAcao, mensagemErro, txt } from '@/lib/acoes';

async function chamar(rpc: 'gerar_previa_folha' | 'fechar_adto_folha' | 'fechar_folha_mes', mes: string): Promise<EstadoAcao> {
  if (!/^\d{4}-\d{2}$/.test(mes)) return { erro: 'Mês inválido.' };
  const { supabase } = await exigirPapel('admin', 'rh', 'financeiro');
  const { error } = await supabase.rpc(rpc as never, { p_mes: `${mes}-01` } as never);
  if (error) return { erro: mensagemErro(error) };
  revalidatePath('/dp/folha-completa');
  return { ok: 'Feito.' };
}

export async function gerarPreviaFolha(_: EstadoAcao, f: FormData): Promise<EstadoAcao> {
  return chamar('gerar_previa_folha', String(txt(f, 'mes') ?? ''));
}
export async function fecharAdto(_: EstadoAcao, f: FormData): Promise<EstadoAcao> {
  return chamar('fechar_adto_folha', String(txt(f, 'mes') ?? ''));
}
export async function fecharFolhaMes(_: EstadoAcao, f: FormData): Promise<EstadoAcao> {
  return chamar('fechar_folha_mes', String(txt(f, 'mes') ?? ''));
}
