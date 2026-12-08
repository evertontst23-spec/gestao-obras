import { exigirSuperadmin } from '@/lib/sessao';
import { criarTenant, mudarStatusTenant } from './acoes';
import Link from 'next/link';

export const metadata = { title: 'Tenants' };

type TenantResumo = {
  id: string;
  nome: string;
  slug: string | null;
  cnpj: string | null;
  status: string;
  trial_ate: string | null;
  criado_em: string;
  membros_ativos: number;
  funcionarios_ativos: number;
  obras: number;
};

export default async function Tenants() {
  const { supabase } = await exigirSuperadmin();
  const res = await supabase
    .schema('admin' as never)
    .from('v_tenants_resumo' as never)
    .select('*')
    .order('criado_em', { ascending: false });
  const tenants = ((res as { data: unknown }).data ?? []) as TenantResumo[];

  return (
    <>
      <div className="mb-6 flex items-end justify-between">
        <h1 className="text-2xl font-extrabold text-concreto-900">Tenants ({tenants.length})</h1>
      </div>

      <div className="mb-6 rounded-lg border border-concreto-200 bg-white p-4">
        <h2 className="mb-3 text-sm font-semibold text-concreto-700">Criar novo tenant</h2>
        <form action={criarTenant} className="grid grid-cols-1 gap-3 md:grid-cols-4">
          <input name="nome" placeholder="Nome (ex: Construtora X)" required className="rounded-md border border-concreto-300 px-3 py-2 text-sm md:col-span-2" />
          <input name="slug" placeholder="slug-url" className="rounded-md border border-concreto-300 px-3 py-2 text-sm" />
          <input name="cnpj" placeholder="CNPJ (opcional)" className="rounded-md border border-concreto-300 px-3 py-2 text-sm" />
          <select name="status" defaultValue="em_trial" className="rounded-md border border-concreto-300 px-3 py-2 text-sm">
            <option value="ativo">Ativo</option>
            <option value="em_trial">Em trial (14 dias)</option>
            <option value="suspenso">Suspenso</option>
          </select>
          <div className="md:col-span-3">
            <button type="submit" className="rounded-md bg-concreto-900 px-4 py-2 text-sm font-semibold text-white hover:bg-concreto-800">
              Criar tenant
            </button>
          </div>
        </form>
      </div>

      <div className="overflow-hidden rounded-lg border border-concreto-200 bg-white">
        <table className="w-full text-sm">
          <thead className="bg-concreto-50 text-xs uppercase text-concreto-500">
            <tr>
              <th className="px-3 py-2 text-left">Nome</th>
              <th className="px-3 py-2 text-left">Slug</th>
              <th className="px-3 py-2 text-left">CNPJ</th>
              <th className="px-3 py-2 text-left">Status</th>
              <th className="px-3 py-2 text-right">Membros</th>
              <th className="px-3 py-2 text-right">Func.</th>
              <th className="px-3 py-2 text-right">Obras</th>
              <th className="px-3 py-2 text-left">Trial até</th>
              <th className="px-3 py-2 text-left">Criado em</th>
              <th className="px-3 py-2 text-right">Ações</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-concreto-100">
            {tenants.map((t) => (
              <tr key={t.id}>
                <td className="px-3 py-2 font-semibold">
                  <Link href={`/admin/tenants/${t.id}`} className="text-sinal-700 hover:underline">
                    {t.nome}
                  </Link>
                </td>
                <td className="px-3 py-2 font-mono text-xs text-concreto-500">{t.slug ?? '—'}</td>
                <td className="px-3 py-2 font-mono text-xs">{t.cnpj ?? '—'}</td>
                <td className="px-3 py-2">{t.status}</td>
                <td className="px-3 py-2 text-right font-mono">{t.membros_ativos}</td>
                <td className="px-3 py-2 text-right font-mono">{t.funcionarios_ativos}</td>
                <td className="px-3 py-2 text-right font-mono">{t.obras}</td>
                <td className="px-3 py-2 text-xs">{t.trial_ate ?? '—'}</td>
                <td className="px-3 py-2 text-xs text-concreto-500">
                  {new Date(t.criado_em).toLocaleDateString('pt-BR')}
                </td>
                <td className="px-3 py-2 text-right">
                  <form action={mudarStatusTenant} className="inline-flex gap-1">
                    <input type="hidden" name="id" value={t.id} />
                    <select name="status" defaultValue={t.status} className="rounded border border-concreto-300 px-1 py-0.5 text-xs">
                      <option value="ativo">ativo</option>
                      <option value="em_trial">em_trial</option>
                      <option value="suspenso">suspenso</option>
                      <option value="cancelado">cancelado</option>
                    </select>
                    <button type="submit" className="rounded bg-concreto-200 px-2 py-0.5 text-xs font-semibold hover:bg-concreto-300">
                      ✓
                    </button>
                  </form>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}
