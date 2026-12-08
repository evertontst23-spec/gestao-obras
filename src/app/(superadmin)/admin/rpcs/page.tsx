import { exigirSuperadmin } from '@/lib/sessao';
import Link from 'next/link';

export const metadata = { title: 'RPCs tenant review' };

type RpcReview = {
  rpc: string;
  auditada: boolean;
  auditada_em: string | null;
  observacao: string | null;
  severidade: 'alta' | 'media' | 'baixa' | 'nao_aplicavel';
};

const SEV_ORDEM = { alta: 1, media: 2, baixa: 3, nao_aplicavel: 4 } as const;
const SEV_COR = {
  alta: 'bg-atraso-100 text-atraso-700',
  media: 'bg-atencao-100 text-atencao-700',
  baixa: 'bg-concreto-100 text-concreto-600',
  nao_aplicavel: 'bg-concreto-50 text-concreto-400',
} as const;

export default async function RpcsReview() {
  const { supabase } = await exigirSuperadmin();
  const res = await supabase
    .schema('admin' as never)
    .from('rpcs_tenant_review' as never)
    .select('*');
  const linhas = (((res as { data: unknown }).data ?? []) as RpcReview[])
    .sort((a, b) => SEV_ORDEM[a.severidade] - SEV_ORDEM[b.severidade] || a.rpc.localeCompare(b.rpc));

  const pendentes = linhas.filter((l) => !l.auditada);
  const auditadas = linhas.filter((l) => l.auditada);

  return (
    <>
      <div className="mb-4 flex items-end justify-between">
        <h1 className="text-2xl font-extrabold text-concreto-900">
          RPCs tenant-review ({auditadas.length}/{linhas.length})
        </h1>
        <Link href="/admin" className="text-sm text-sinal-700 hover:underline">
          ← painel
        </Link>
      </div>

      <p className="mb-6 max-w-3xl text-sm text-concreto-600">
        Esta lista cataloga todas as RPCs <code className="rounded bg-concreto-100 px-1">SECURITY DEFINER</code> em <code className="rounded bg-concreto-100 px-1">public</code> que lêem tabelas de negócio. Cada uma precisa ser revisada quanto ao filtro de <code className="rounded bg-concreto-100 px-1">tenant_id</code> antes de abrir cadastro público (Fase 2 do roadmap).
      </p>

      <div className="mb-8">
        <h2 className="mb-3 text-lg font-semibold text-atraso-700">
          Pendentes ({pendentes.length})
        </h2>
        <TabelaRpcs linhas={pendentes} />
      </div>

      <div>
        <h2 className="mb-3 text-lg font-semibold text-sinal-700">
          Auditadas ({auditadas.length})
        </h2>
        <details>
          <summary className="cursor-pointer text-sm text-concreto-600 hover:text-concreto-800">
            mostrar lista completa
          </summary>
          <div className="mt-3">
            <TabelaRpcs linhas={auditadas} />
          </div>
        </details>
      </div>
    </>
  );
}

function TabelaRpcs({ linhas }: { linhas: RpcReview[] }) {
  if (!linhas.length) return <div className="rounded-lg border border-concreto-200 bg-white p-4 text-sm text-concreto-500">Nenhuma.</div>;
  return (
    <div className="overflow-hidden rounded-lg border border-concreto-200 bg-white">
      <table className="w-full text-sm">
        <thead className="bg-concreto-50 text-xs uppercase text-concreto-500">
          <tr>
            <th className="px-3 py-2 text-left">RPC</th>
            <th className="px-3 py-2 text-left">Severidade</th>
            <th className="px-3 py-2 text-left">Observação</th>
            <th className="px-3 py-2 text-left">Auditada em</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-concreto-100">
          {linhas.map((l) => (
            <tr key={l.rpc}>
              <td className="px-3 py-2 font-mono text-xs">{l.rpc}</td>
              <td className="px-3 py-2">
                <span className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${SEV_COR[l.severidade]}`}>
                  {l.severidade}
                </span>
              </td>
              <td className="max-w-md px-3 py-2 text-xs text-concreto-600">{l.observacao ?? '—'}</td>
              <td className="px-3 py-2 text-xs text-concreto-500">
                {l.auditada_em ? new Date(l.auditada_em).toLocaleDateString('pt-BR') : '—'}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
