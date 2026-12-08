'use server';
import { revalidatePath } from 'next/cache';
import { exigirSuperadmin } from '@/lib/sessao';

function txt(f: FormData, nome: string): string | null {
  const v = f.get(nome);
  if (v === null || v === '') return null;
  return typeof v === 'string' ? v.trim() : null;
}

export async function criarTenant(f: FormData) {
  const { supabase } = await exigirSuperadmin();

  const nome = txt(f, 'nome');
  const slug = txt(f, 'slug');
  const cnpj = txt(f, 'cnpj');
  const status = txt(f, 'status') ?? 'em_trial';
  if (!nome) return;

  const trialAte = status === 'em_trial'
    ? new Date(Date.now() + 14 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10)
    : null;

  const { error } = await supabase
    .schema('admin' as never)
    .from('tenants' as never)
    .insert({ nome, slug, cnpj, status, trial_ate: trialAte } as never);

  if (error) {
    console.error('[admin] criarTenant', error);
    return;
  }
  revalidatePath('/admin/tenants');
  revalidatePath('/admin');
}

export async function mudarStatusTenant(f: FormData) {
  const { supabase } = await exigirSuperadmin();
  const id = txt(f, 'id');
  const status = txt(f, 'status');
  if (!id || !status) return;

  const { error } = await supabase
    .schema('admin' as never)
    .from('tenants' as never)
    .update({ status, atualizado_em: new Date().toISOString() } as never)
    .eq('id', id);

  if (error) {
    console.error('[admin] mudarStatusTenant', error);
    return;
  }
  revalidatePath('/admin/tenants');
  revalidatePath(`/admin/tenants/${id}`);
  revalidatePath('/admin');
}
