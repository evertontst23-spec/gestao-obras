import { notFound } from 'next/navigation';
import Link from 'next/link';
import { exigirSuperadmin } from '@/lib/sessao';

export const metadata = { title: 'Tenant' };

type Tenant = {
  id: string;
  nome: string;
  slug: string | null;
  cnpj: string | null;
  status: string;
  trial_ate: string | null;
  criado_em: string;
  configuracoes: Record<string, unknown>;
};

type Membro = {
  usuario_id: string;
  papel: string;
  ativo: boolean;
  convidado_em: string;
  perfil: { nome: string | null; email: string | null } | null;
};

export default async function TenantDetalhe({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const { supabase } = await exigirSuperadmin();

  const tenantRes = await supabase
    .schema('admin' as never)
    .from('tenants' as never)
    .select('*')
    .eq('id', id)
    .maybeSingle();
  const tenant = (tenantRes as { data: unknown }).data as Tenant | null;
  if (!tenant) notFound();

  // Membros deste tenant (precisa service_role ou RPC pra ver perfil - usa JOIN implicit via RLS do schema admin)
  const membrosRes = await supabase
    .schema('admin' as never)
    .from('tenant_membros' as never)
    .select('usuario_id, papel, ativo, convidado_em')
    .eq('tenant_id', id)
    .order('convidado_em', { ascending: false });

  const idsMembros = (((membrosRes as { data: unknown }).data ?? []) as Membro[])
    .map((m) => m.usuario_id);

  const perfisRes = idsMembros.length
    ? await supabase.from('perfis').select('id, nome, email').in('id', idsMembros)
    : { data: [] };
  const perfisMap = new Map<string, { nome: string | null; email: string | null }>();
  for (const p of (perfisRes.data ?? []) as { id: string; nome: string | null; email: string | null }[]) {
    perfisMap.set(p.id, { nome: p.nome, email: p.email });
  }

  const membros = (((membrosRes as { data: unknown }).data ?? []) as Membro[])
    .map((m) => ({ ...m, perfil: perfisMap.get(m.usuario_id) ?? null }));

  return (
    <>
      <div className="mb-4 flex items-center justify-between">
        <h1 className="text-2xl font-extrabold text-concreto-900">{tenant.nome}</h1>
        <Link href="/admin/tenants" className="text-sm text-sinal-700 hover:underline">
          ← todos tenants
        </Link>
      </div>

      <div className="mb-6 grid grid-cols-1 gap-4 md:grid-cols-2">
        <Info rotulo="Status" valor={tenant.status} />
        <Info rotulo="Slug" valor={tenant.slug ?? '—'} />
        <Info rotulo="CNPJ" valor={tenant.cnpj ?? '—'} />
        <Info rotulo="Trial até" valor={tenant.trial_ate ?? '—'} />
        <Info rotulo="Criado em" valor={new Date(tenant.criado_em).toLocaleString('pt-BR')} />
        <Info rotulo="ID" valor={tenant.id} mono />
      </div>

      {tenant.configuracoes && Object.keys(tenant.configuracoes).length > 0 && (
        <div className="mb-6 rounded-lg border border-concreto-200 bg-white p-4">
          <h2 className="mb-2 text-sm font-semibold text-concreto-700">Configurações</h2>
          <pre className="overflow-x-auto rounded bg-concreto-50 p-3 text-xs">{JSON.stringify(tenant.configuracoes, null, 2)}</pre>
        </div>
      )}

      <h2 className="mb-3 text-lg font-semibold text-concreto-800">Membros ({membros.length})</h2>
      <div className="overflow-hidden rounded-lg border border-concreto-200 bg-white">
        <table className="w-full text-sm">
          <thead className="bg-concreto-50 text-xs uppercase text-concreto-500">
            <tr>
              <th className="px-3 py-2 text-left">Nome</th>
              <th className="px-3 py-2 text-left">E-mail</th>
              <th className="px-3 py-2 text-left">Papel</th>
              <th className="px-3 py-2 text-left">Status</th>
              <th className="px-3 py-2 text-left">Convidado em</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-concreto-100">
            {membros.map((m) => (
              <tr key={m.usuario_id}>
                <td className="px-3 py-2">{m.perfil?.nome ?? '—'}</td>
                <td className="px-3 py-2 text-concreto-500">{m.perfil?.email ?? '—'}</td>
                <td className="px-3 py-2 font-mono text-xs">{m.papel}</td>
                <td className="px-3 py-2">{m.ativo ? 'ativo' : 'inativo'}</td>
                <td className="px-3 py-2 text-xs text-concreto-500">
                  {new Date(m.convidado_em).toLocaleDateString('pt-BR')}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}

function Info({ rotulo, valor, mono = false }: { rotulo: string; valor: string; mono?: boolean }) {
  return (
    <div className="rounded-lg border border-concreto-200 bg-white p-3">
      <div className="text-xs uppercase tracking-wide text-concreto-500">{rotulo}</div>
      <div className={`${mono ? 'font-mono text-sm' : 'text-lg font-semibold'} text-concreto-900`}>{valor}</div>
    </div>
  );
}
