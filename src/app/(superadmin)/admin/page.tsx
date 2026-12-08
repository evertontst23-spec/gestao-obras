import { exigirSuperadmin } from '@/lib/sessao';
import Link from 'next/link';

export const metadata = { title: 'Painel' };

type TenantResumo = {
  id: string;
  nome: string;
  slug: string | null;
  status: string;
  membros_ativos: number;
  funcionarios_ativos: number;
  obras: number;
  ultima_atividade: string | null;
};

type RpcStats = {
  total: number;
  auditadas: number;
};

export default async function AdminHome() {
  const { supabase } = await exigirSuperadmin();

  const [tenantsRes, rpcsRes] = await Promise.all([
    supabase.schema('admin' as never).from('v_tenants_resumo' as never).select('*').order('nome'),
    supabase.schema('admin' as never).from('rpcs_tenant_review' as never).select('auditada'),
  ]);

  const tenants = ((tenantsRes as { data: unknown }).data ?? []) as TenantResumo[];
  const rpcLinhas = ((rpcsRes as { data: unknown }).data ?? []) as { auditada: boolean }[];
  const rpcStats: RpcStats = {
    total: rpcLinhas.length,
    auditadas: rpcLinhas.filter((r) => r.auditada).length,
  };

  const totais = {
    tenants: tenants.length,
    ativos: tenants.filter((t) => t.status === 'ativo').length,
    emTrial: tenants.filter((t) => t.status === 'em_trial').length,
    membros: tenants.reduce((s, t) => s + Number(t.membros_ativos), 0),
    funcionarios: tenants.reduce((s, t) => s + Number(t.funcionarios_ativos), 0),
    obras: tenants.reduce((s, t) => s + Number(t.obras), 0),
  };

  return (
    <>
      <h1 className="mb-6 text-2xl font-extrabold text-concreto-900">Painel da plataforma</h1>

      <div className="mb-6 grid grid-cols-2 gap-3 md:grid-cols-6">
        <Card label="Tenants" valor={totais.tenants} />
        <Card label="Ativos" valor={totais.ativos} tom="ok" />
        <Card label="Em trial" valor={totais.emTrial} tom={totais.emTrial > 0 ? 'atencao' : 'neutro'} />
        <Card label="Membros" valor={totais.membros} />
        <Card label="Funcionários" valor={totais.funcionarios} />
        <Card label="Obras" valor={totais.obras} />
      </div>

      <div className="mb-6 rounded-lg border border-concreto-200 bg-white p-4">
        <h2 className="mb-3 text-sm font-semibold text-concreto-700">RPCs auditadas (Fase 1)</h2>
        <div className="flex items-end gap-4">
          <div className="text-3xl font-bold text-concreto-900">
            {rpcStats.auditadas}/{rpcStats.total}
          </div>
          <div className="mb-1 flex-1">
            <div className="h-2 overflow-hidden rounded-full bg-concreto-100">
              <div
                className="h-full bg-sinal-500"
                style={{ width: `${rpcStats.total ? (rpcStats.auditadas / rpcStats.total) * 100 : 0}%` }}
              />
            </div>
            <p className="mt-1 text-xs text-concreto-500">
              Progresso de refatoração das RPCs SECURITY DEFINER para serem tenant-aware. Precisa chegar a 100% antes de abrir cadastro do 2º tenant.
            </p>
          </div>
          <Link href="/admin/rpcs" className="text-xs font-semibold text-sinal-700 hover:underline">
            ver detalhes →
          </Link>
        </div>
      </div>

      <div className="mb-3 flex items-center justify-between">
        <h2 className="text-lg font-semibold text-concreto-800">Tenants</h2>
        <Link href="/admin/tenants" className="text-sm font-semibold text-sinal-700 hover:underline">
          ver lista completa →
        </Link>
      </div>

      <div className="overflow-hidden rounded-lg border border-concreto-200 bg-white">
        <table className="w-full text-sm">
          <thead className="bg-concreto-50 text-xs uppercase text-concreto-500">
            <tr>
              <th className="px-3 py-2 text-left">Nome</th>
              <th className="px-3 py-2 text-left">Slug</th>
              <th className="px-3 py-2 text-left">Status</th>
              <th className="px-3 py-2 text-right">Membros</th>
              <th className="px-3 py-2 text-right">Funcionários</th>
              <th className="px-3 py-2 text-right">Obras</th>
              <th className="px-3 py-2 text-left">Última atividade</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-concreto-100">
            {tenants.map((t) => (
              <tr key={t.id}>
                <td className="px-3 py-2">
                  <Link href={`/admin/tenants/${t.id}`} className="font-semibold text-sinal-700 hover:underline">
                    {t.nome}
                  </Link>
                </td>
                <td className="px-3 py-2 font-mono text-xs text-concreto-500">{t.slug ?? '—'}</td>
                <td className="px-3 py-2"><StatusChip status={t.status} /></td>
                <td className="px-3 py-2 text-right font-mono">{t.membros_ativos}</td>
                <td className="px-3 py-2 text-right font-mono">{t.funcionarios_ativos}</td>
                <td className="px-3 py-2 text-right font-mono">{t.obras}</td>
                <td className="px-3 py-2 text-xs text-concreto-500">
                  {t.ultima_atividade ? new Date(t.ultima_atividade).toLocaleString('pt-BR') : '—'}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}

function Card({ label, valor, tom = 'neutro' }: { label: string; valor: number; tom?: 'neutro' | 'ok' | 'atencao' }) {
  const cores = {
    neutro: 'border-concreto-200 bg-white',
    ok: 'border-sinal-200 bg-sinal-50',
    atencao: 'border-atencao-200 bg-atencao-50',
  } as const;
  return (
    <div className={`rounded-lg border p-3 ${cores[tom]}`}>
      <div className="text-xs uppercase tracking-wide text-concreto-500">{label}</div>
      <div className="text-2xl font-bold text-concreto-900">{valor.toLocaleString('pt-BR')}</div>
    </div>
  );
}

function StatusChip({ status }: { status: string }) {
  const map: Record<string, string> = {
    ativo:      'bg-sinal-100 text-sinal-700',
    em_trial:   'bg-atencao-100 text-atencao-700',
    suspenso:   'bg-atraso-100 text-atraso-700',
    cancelado:  'bg-concreto-200 text-concreto-600',
  };
  return <span className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${map[status] ?? 'bg-concreto-100'}`}>{status}</span>;
}
