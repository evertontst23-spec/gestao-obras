'use server';
import { revalidatePath } from 'next/cache';
import { exigirPapel } from '@/lib/sessao';
import { z } from 'zod';

const sch = z.object({ mes: z.string().regex(/^\d{4}-\d{2}$/) });

async function chamar(rpc: 'gerar_previa_folha' | 'fechar_adto_folha' | 'fechar_folha_mes', mes: string) {
  const parsed = sch.safeParse({ mes });
  if (!parsed.success) return { erro: 'Mes invalido.' };
  const { supabase } = await exigirPapel('admin', 'rh', 'financeiro');
  const { error } = await supabase.rpc(rpc as never, { p_mes: `${mes}-01` } as never);
  if (error) return { erro: error.message };
  revalidatePath('/dp/folha-completa');
  return { ok: true as const };
}

export async function gerarPreviaFolha(fd: FormData) { return chamar('gerar_previa_folha', String(fd.get('mes') ?? '')); }
export async function fecharAdto(fd: FormData)        { return chamar('fechar_adto_folha', String(fd.get('mes') ?? '')); }
export async function fecharFolhaMes(fd: FormData)    { return chamar('fechar_folha_mes', String(fd.get('mes') ?? '')); }
