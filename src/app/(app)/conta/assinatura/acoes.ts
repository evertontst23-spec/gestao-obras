'use server';
import { revalidatePath } from 'next/cache';
import { exigirPapel } from '@/lib/sessao';
import { criarClienteAdmin } from '@/lib/supabase/admin';
import { criarCustomer, criarAssinatura, cancelarAssinatura } from '@/lib/asaas';

type Assinatura = {
  id: string;
  tenant_id: string;
  plano_id: string;
  ciclo: 'mensal' | 'anual';
  valor_centavos: number;
  status: string;
  trial_ate: string | null;
  asaas_customer_id: string | null;
  asaas_subscription_id: string | null;
};

type Tenant = { id: string; nome: string; cnpj: string | null };

/**
 * Ativa o pagamento: cria o customer e a assinatura recorrente no Asaas,
 * e salva os ids. Executavel pelo admin do tenant quando o trial esta
 * para acabar OU ja terminou.
 */
export async function ativarPagamento() {
  const { supabase, perfil } = await exigirPapel('admin');

  // 1) Descobre o tenant do usuario
  const { data: membroData } = await supabase
    .schema('admin' as never)
    .from('tenant_membros' as never)
    .select('tenant_id')
    .eq('usuario_id', perfil.id)
    .eq('ativo', true)
    .limit(1)
    .maybeSingle();
  const membro = membroData as { tenant_id: string } | null;
  if (!membro) return { erro: 'Voce nao esta associado a nenhum tenant.' };

  // 2) Busca tenant + assinatura atual + perfil completo
  const [tRes, aRes] = await Promise.all([
    supabase.schema('admin' as never).from('tenants' as never)
      .select('id, nome, cnpj').eq('id', membro.tenant_id).maybeSingle(),
    supabase.schema('admin' as never).from('assinaturas' as never)
      .select('*').eq('tenant_id', membro.tenant_id)
      .in('status', ['em_trial', 'ativa', 'em_atraso'])
      .order('iniciada_em', { ascending: false }).limit(1).maybeSingle(),
  ]);

  const tenant = (tRes as { data: Tenant | null }).data;
  const assin = (aRes as { data: Assinatura | null }).data;
  if (!tenant || !assin) return { erro: 'Dados do tenant/assinatura nao encontrados.' };
  if (assin.asaas_subscription_id) return { erro: 'Pagamento ja ativado para esta assinatura.' };

  // 3) Cria customer no Asaas
  const customer = await criarCustomer({
    name: tenant.nome,
    email: perfil.email ?? '',
    cpfCnpj: tenant.cnpj,
    phone: perfil.telefone,
    externalReference: tenant.id,
  }).catch((e: Error) => ({ erro: e.message } as const));
  if ('erro' in customer) return { erro: 'Falha ao criar cliente no Asaas: ' + customer.erro };

  // 4) Cria assinatura recorrente
  const primeiraData = assin.trial_ate ?? new Date(Date.now() + 24 * 3600_000).toISOString().slice(0, 10);
  const asaasSub = await criarAssinatura({
    customer: customer.id,
    valorCentavos: assin.valor_centavos,
    ciclo: assin.ciclo,
    primeiraCobranca: primeiraData,
    descricao: `CAD Gestao de Obras - ${tenant.nome}`,
    externalReference: assin.id,
  }).catch((e: Error) => ({ erro: e.message } as const));
  if ('erro' in asaasSub) return { erro: 'Falha ao criar assinatura no Asaas: ' + asaasSub.erro };

  // 5) Persiste os ids - via service_role para bypassar RLS
  const sbAdmin = criarClienteAdmin();
  const upd = await sbAdmin
    .schema('admin' as never)
    .from('assinaturas' as never)
    .update({
      asaas_customer_id: customer.id,
      asaas_subscription_id: asaasSub.id,
      asaas_meta: { criada_em: new Date().toISOString() },
    } as never)
    .eq('id', assin.id);
  if ((upd as { error?: Error }).error) {
    // Rollback: cancela a assinatura no Asaas para nao ficar duplicata
    await cancelarAssinatura(asaasSub.id).catch(() => {});
    return { erro: 'Falha ao salvar a assinatura: ' + (upd as { error: Error }).error.message };
  }

  revalidatePath('/conta/assinatura');
  return { ok: true, invoiceUrl: null };
}

/** Cancela a assinatura atual (fim do ciclo). */
export async function cancelarAssinaturaAcao(fd: FormData) {
  const { supabase, perfil } = await exigirPapel('admin');
  const motivo = String(fd.get('motivo') ?? '').trim() || null;

  const { data: membroData } = await supabase
    .schema('admin' as never)
    .from('tenant_membros' as never)
    .select('tenant_id')
    .eq('usuario_id', perfil.id).eq('ativo', true).limit(1).maybeSingle();
  const membro = membroData as { tenant_id: string } | null;
  if (!membro) return;

  const { data: aData } = await supabase
    .schema('admin' as never)
    .from('assinaturas' as never)
    .select('id, asaas_subscription_id')
    .eq('tenant_id', membro.tenant_id)
    .in('status', ['em_trial', 'ativa', 'em_atraso'])
    .order('iniciada_em', { ascending: false }).limit(1).maybeSingle();
  const a = aData as { id: string; asaas_subscription_id: string | null } | null;
  if (!a) return;

  if (a.asaas_subscription_id) {
    await cancelarAssinatura(a.asaas_subscription_id).catch((e: Error) => {
      console.error('[asaas] falha cancelar', e.message);
    });
  }

  const sbAdmin = criarClienteAdmin();
  await sbAdmin
    .schema('admin' as never)
    .from('assinaturas' as never)
    .update({ status: 'cancelada', cancelada_em: new Date().toISOString(), motivo_cancelamento: motivo } as never)
    .eq('id', a.id);

  revalidatePath('/conta/assinatura');
}
