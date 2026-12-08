import { exigirPapel } from '@/lib/sessao';
import { Cabecalho, Cartao, Vazio } from '@/components/ui';
import { dataHora } from '@/lib/formato';

export const metadata = { title: 'Auditoria' };

type Linha = {
  id: number;
  tabela: string;
  registro_id: string | null;
  acao: 'INSERT' | 'UPDATE' | 'DELETE';
  usuario_id: string | null;
  antes: unknown;
  depois: unknown;
  criado_em: string;
  perfis?: { nome: string | null; email: string | null } | null;
};

const ACAO_COR: Record<Linha['acao'], string> = {
  INSERT: 'bg-sinal-100 text-sinal-700',
  UPDATE: 'bg-atencao-100 text-atencao-700',
  DELETE: 'bg-atraso-100 text-atraso-700',
};

function Chip({ acao }: { acao: Linha['acao'] }) {
  return (
    <span className={`inline-flex items-center rounded-full px-2 py-0.5 text-[11px] font-semibold ${ACAO_COR[acao]}`}>
      {acao}
    </span>
  );
}

function Diff({ antes, depois }: { antes: unknown; depois: unknown }) {
  // Mostra so as chaves que mudaram, lado a lado. Serve para quem lê rápido entender o que foi alterado.
  const a = (antes ?? {}) as Record<string, unknown>;
  const d = (depois ?? {}) as Record<string, unknown>;
  const chaves = Array.from(new Set([...Object.keys(a), ...Object.keys(d)])).filter((k) => JSON.stringify(a[k]) !== JSON.stringify(d[k]));
  if (chaves.length === 0) return <span className="text-xs text-concreto-400">—</span>;
  return (
    <ul className="space-y-0.5 text-xs">
      {chaves.slice(0, 5).map((k) => (
        <li key={k} className="flex gap-2">
          <code className="shrink-0 text-concreto-500">{k}:</code>
          <span className="truncate text-atraso-700 line-through">{formatar(a[k])}</span>
          <span className="shrink-0 text-concreto-400">→</span>
          <span className="truncate text-sinal-700">{formatar(d[k])}</span>
        </li>
      ))}
      {chaves.length > 5 && <li className="text-[10px] text-concreto-400">… +{chaves.length - 5} outros campos</li>}
    </ul>
  );
}

function formatar(v: unknown): string {
  if (v === null || v === undefined) return '—';
  if (typeof v === 'object') return JSON.stringify(v).slice(0, 60);
  return String(v).slice(0, 60);
}

export default async function Auditoria({ searchParams }: { searchParams: Promise<{ tabela?: string; acao?: string; usuario?: string; desde?: string; ate?: string }> }) {
  const sp = await searchParams;
  const { supabase } = await exigirPapel('admin');

  // Filtros
  let q = supabase
    .from('auditoria')
    .select('id, tabela, registro_id, acao, usuario_id, antes, depois, criado_em, perfis:usuario_id(nome, email)')
    .order('criado_em', { ascending: false })
    .limit(200);
  if (sp.tabela) q = q.eq('tabela', sp.tabela);
  if (sp.acao) q = q.eq('acao', sp.acao);
  if (sp.usuario) q = q.eq('usuario_id', sp.usuario);
  if (sp.desde) q = q.gte('criado_em', sp.desde);
  if (sp.ate) q = q.lte('criado_em', sp.ate);

  const { data: linhas, error } = await q.returns<Linha[]>();

  // Carregamentos auxiliares para popular filtros.
  // A RPC auditoria_tabelas_distintas nao esta nos types gerados do Supabase,
  // entao o SDK infere o `data` como um stub de erro: forco o cast para o tipo
  // real retornado pela funcao SQL (tabela + contagem).
  const [tabelasRpc, usuariosRes] = await Promise.all([
    supabase.rpc('auditoria_tabelas_distintas'),
    supabase.from('perfis').select('id, nome, email').eq('ativo', true).order('nome'),
  ]);
  const tabelas = ((tabelasRpc.data as unknown) as { tabela: string; n: number }[] | null) ?? [];
  const usuarios = (usuariosRes.data ?? []) as { id: string; nome: string | null; email: string | null }[];

  return (
    <>
      <Cabecalho
        titulo="Auditoria"
        sub={`Últimas ${linhas?.length ?? 0} ações sobre dados do sistema (limite 200 por consulta).`}
      />

      <Cartao titulo="Filtros" className="mb-4 nao-imprimir">
        <form className="grid grid-cols-1 gap-3 sm:grid-cols-2 md:grid-cols-5" method="get">
          <label className="text-xs">
            <span className="mb-1 block text-concreto-600">Tabela</span>
            <select name="tabela" defaultValue={sp.tabela ?? ''} className="w-full rounded-md border border-concreto-300 bg-superficie px-2 py-1.5 text-sm">
              <option value="">Todas</option>
              {tabelas.map((t) => (
                <option key={t.tabela} value={t.tabela}>{t.tabela} ({t.n})</option>
              ))}
            </select>
          </label>
          <label className="text-xs">
            <span className="mb-1 block text-concreto-600">Ação</span>
            <select name="acao" defaultValue={sp.acao ?? ''} className="w-full rounded-md border border-concreto-300 bg-superficie px-2 py-1.5 text-sm">
              <option value="">Todas</option>
              <option value="INSERT">INSERT</option>
              <option value="UPDATE">UPDATE</option>
              <option value="DELETE">DELETE</option>
            </select>
          </label>
          <label className="text-xs">
            <span className="mb-1 block text-concreto-600">Usuário</span>
            <select name="usuario" defaultValue={sp.usuario ?? ''} className="w-full rounded-md border border-concreto-300 bg-superficie px-2 py-1.5 text-sm">
              <option value="">Todos</option>
              {usuarios.map((u) => (
                <option key={u.id} value={u.id}>{u.nome ?? u.email ?? u.id.slice(0, 8)}</option>
              ))}
            </select>
          </label>
          <label className="text-xs">
            <span className="mb-1 block text-concreto-600">De</span>
            <input type="date" name="desde" defaultValue={sp.desde ?? ''} className="w-full rounded-md border border-concreto-300 bg-superficie px-2 py-1.5 text-sm" />
          </label>
          <label className="text-xs">
            <span className="mb-1 block text-concreto-600">Até</span>
            <input type="date" name="ate" defaultValue={sp.ate ?? ''} className="w-full rounded-md border border-concreto-300 bg-superficie px-2 py-1.5 text-sm" />
          </label>
          <div className="col-span-full flex gap-2">
            <button type="submit" className="rounded-md bg-concreto-900 px-4 py-2 text-sm font-semibold text-white hover:bg-concreto-800">
              Filtrar
            </button>
            <a href="/auditoria" className="rounded-md border border-concreto-300 bg-superficie px-4 py-2 text-sm font-semibold text-concreto-700 hover:bg-concreto-50">
              Limpar
            </a>
          </div>
        </form>
      </Cartao>

      {error && <p className="mb-4 rounded-md bg-atraso-50 px-3 py-2 text-sm text-atraso-700">{error.message}</p>}

      {!linhas?.length ? (
        <Vazio>Nenhum registro encontrado com os filtros atuais.</Vazio>
      ) : (
        <div className="overflow-x-auto rounded-lg border border-concreto-200 bg-superficie">
          <table className="tabela whitespace-nowrap">
            <thead>
              <tr>
                <th>Quando</th>
                <th>Usuário</th>
                <th>Ação</th>
                <th>Tabela</th>
                <th>Registro</th>
                <th className="whitespace-normal">Alterações</th>
              </tr>
            </thead>
            <tbody>
              {linhas.map((l) => (
                <tr key={l.id}>
                  <td className="text-xs">{dataHora(l.criado_em)}</td>
                  <td className="text-xs">
                    {l.perfis?.nome ?? l.perfis?.email ?? (l.usuario_id ? l.usuario_id.slice(0, 8) : '—')}
                  </td>
                  <td><Chip acao={l.acao} /></td>
                  <td className="font-mono text-xs">{l.tabela}</td>
                  <td className="font-mono text-[11px] text-concreto-500">{l.registro_id?.slice(0, 8) ?? '—'}</td>
                  <td className="whitespace-normal">
                    {l.acao === 'DELETE' ? (
                      <span className="text-xs text-atraso-700">Registro excluído</span>
                    ) : l.acao === 'INSERT' ? (
                      <span className="text-xs text-sinal-700">Registro criado</span>
                    ) : (
                      <Diff antes={l.antes} depois={l.depois} />
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}
