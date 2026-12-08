import { exigirPapel } from '@/lib/sessao';
import { Cabecalho, Cartao, Vazio } from '@/components/ui';
import { AtivarPagamento, CancelarAssinatura } from './AcoesCliente';

export const metadata = { title: 'Assinatura' };

type Plano = { id: string; slug: string; nome: string; preco_mensal_centavos: number; preco_anual_centavos: number | null };
type Assinatura = {
  id: string;
  tenant_id: string;
  plano_id: string;
  ciclo: 'mensal' | 'anual';
  status: string;
  valor_centavos: number;
  proxima_cobranca: string | null;
  trial_ate: string | null;
  iniciada_em: string;
  cancelada_em: string | null;
  asaas_subscription_id: string | null;
};
type Fatura = {
  id: string;
  competencia: string;
  valor_centavos: number;
  status: string;
  vencimento: string;
  paga_em: string | null;
  link_pagamento: string | null;
  link_boleto: string | null;
};

const STATUS_COR: Record<string, string> = {
  em_trial:   'bg-atencao-100 text-atencao-700',
  ativa:      'bg-sinal-100 text-sinal-700',
  em_atraso:  'bg-atraso-100 text-atraso-700',
  suspensa:   'bg-atraso-200 text-atraso-800',
  cancelada:  'bg-concreto-200 text-concreto-600',
  encerrada:  'bg-concreto-200 text-concreto-600',
  pendente:   'bg-concreto-100 text-concreto-700',
  paga:       'bg-sinal-100 text-sinal-700',
  vencida:    'bg-atraso-100 text-atraso-700',
  estornada:  'bg-concreto-200 text-concreto-600',
};

function reais(centavos: number): string {
  return `R$ ${(centavos / 100).toLocaleString('pt-BR', { minimumFractionDigits: 2 })}`;
}

export default async function Assinatura() {
  const { supabase, perfil } = await exigirPapel('admin');

  // Descobre tenant do usuario
  const { data: mData } = await supabase
    .schema('admin' as never)
    .from('tenant_membros' as never)
    .select('tenant_id')
    .eq('usuario_id', perfil.id).eq('ativo', true).limit(1).maybeSingle();
  const membro = mData as { tenant_id: string } | null;
  if (!membro) return <Vazio>Sem tenant associado.</Vazio>;

  const [aRes, pRes, fRes] = await Promise.all([
    supabase.schema('admin' as never).from('assinaturas' as never)
      .select('*').eq('tenant_id', membro.tenant_id)
      .order('iniciada_em', { ascending: false }).limit(1).maybeSingle(),
    supabase.schema('admin' as never).from('planos' as never).select('id, slug, nome, preco_mensal_centavos, preco_anual_centavos'),
    supabase.schema('admin' as never).from('faturas' as never)
      .select('*').eq('tenant_id', membro.tenant_id)
      .order('competencia', { ascending: false }).limit(12),
  ]);

  const assin = (aRes as { data: Assinatura | null }).data;
  const planos = (((pRes as { data: unknown }).data ?? []) as Plano[]);
  const faturas = (((fRes as { data: unknown }).data ?? []) as Fatura[]);
  const plano = assin ? planos.find((p) => p.id === assin.plano_id) : null;

  const trialTermina = assin?.status === 'em_trial' && assin.trial_ate
    ? Math.ceil((new Date(assin.trial_ate).getTime() - Date.now()) / (24 * 3600_000))
    : null;

  return (
    <>
      <Cabecalho titulo="Assinatura" sub="Plano, faturas e situação de cobrança do seu tenant." />

      {!assin ? (
        <Vazio>Nenhuma assinatura encontrada para este tenant.</Vazio>
      ) : (
        <>
          <Cartao titulo="Plano atual" className="mb-4">
            <div className="grid grid-cols-2 gap-4 md:grid-cols-4">
              <Info rotulo="Plano" valor={plano?.nome ?? '—'} grande />
              <Info rotulo="Ciclo" valor={assin.ciclo === 'anual' ? 'Anual' : 'Mensal'} />
              <Info rotulo="Valor" valor={reais(assin.valor_centavos) + (assin.ciclo === 'anual' ? '/ano' : '/mês')} />
              <Info rotulo="Status" chip={<span className={`rounded-full px-2 py-0.5 text-xs font-semibold ${STATUS_COR[assin.status]}`}>{assin.status}</span>} />
            </div>

            {trialTermina !== null && (
              <div className="mt-4 rounded-md bg-atencao-50 px-3 py-2 text-sm text-atencao-800">
                {trialTermina > 0
                  ? <>Trial ativo. Faltam <b>{trialTermina} dia(s)</b> (até {assin.trial_ate}). Ative o pagamento agora para não perder o acesso.</>
                  : <>Trial terminou em {assin.trial_ate}. Ative o pagamento para continuar.</>
                }
              </div>
            )}

            <div className="mt-4 flex flex-wrap gap-3">
              {!assin.asaas_subscription_id && assin.status !== 'cancelada' && (
                <AtivarPagamento />
              )}
              {assin.asaas_subscription_id && (
                <span className="text-xs text-concreto-500">
                  Assinatura Asaas ativa · id <code className="font-mono">{assin.asaas_subscription_id}</code>
                </span>
              )}
              {['em_trial','ativa','em_atraso'].includes(assin.status) && (
                <CancelarAssinatura />
              )}
            </div>
          </Cartao>

          <Cartao titulo="Faturas">
            {!faturas.length ? (
              <Vazio>Sem faturas ainda. Quando o Asaas emitir, elas aparecem aqui.</Vazio>
            ) : (
              <div className="overflow-x-auto">
                <table className="tabela">
                  <thead>
                    <tr>
                      <th>Competência</th>
                      <th>Vencimento</th>
                      <th className="text-right">Valor</th>
                      <th>Status</th>
                      <th>Paga em</th>
                      <th></th>
                    </tr>
                  </thead>
                  <tbody>
                    {faturas.map((f) => (
                      <tr key={f.id}>
                        <td>{new Date(f.competencia).toLocaleDateString('pt-BR', { month: 'long', year: 'numeric' })}</td>
                        <td>{new Date(f.vencimento).toLocaleDateString('pt-BR')}</td>
                        <td className="text-right font-mono">{reais(f.valor_centavos)}</td>
                        <td><span className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${STATUS_COR[f.status]}`}>{f.status}</span></td>
                        <td className="text-xs">{f.paga_em ? new Date(f.paga_em).toLocaleDateString('pt-BR') : '—'}</td>
                        <td className="text-right">
                          {f.link_pagamento && (
                            <a href={f.link_pagamento} target="_blank" rel="noopener" className="text-sinal-700 hover:underline">pagar →</a>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </Cartao>
        </>
      )}
    </>
  );
}

function Info({ rotulo, valor, chip, grande = false }: { rotulo: string; valor?: string; chip?: React.ReactNode; grande?: boolean }) {
  return (
    <div>
      <div className="text-xs uppercase tracking-wide text-concreto-500">{rotulo}</div>
      <div className={`${grande ? 'text-xl font-bold' : 'text-base font-semibold'} text-concreto-900`}>
        {chip ?? valor ?? '—'}
      </div>
    </div>
  );
}
