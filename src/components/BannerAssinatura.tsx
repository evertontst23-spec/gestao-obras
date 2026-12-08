// Server component. Mostra banner persistente no topo quando a assinatura
// esta em trial perto do fim, em atraso ou suspensa. Invisivel em caso de
// assinatura 'ativa' ou quando nao ha tenant.

import { obterSessao } from '@/lib/sessao';
import Link from 'next/link';

type Assinatura = {
  status: string;
  trial_ate: string | null;
};

export async function BannerAssinatura() {
  const { supabase, perfil } = await obterSessao();

  // Pega tenant do usuario (primeiro ativo)
  const { data: mData } = await supabase
    .schema('admin' as never)
    .from('tenant_membros' as never)
    .select('tenant_id')
    .eq('usuario_id', perfil.id).eq('ativo', true).limit(1).maybeSingle();
  const membro = mData as { tenant_id: string } | null;
  if (!membro) return null;

  const { data: aData } = await supabase
    .schema('admin' as never)
    .from('assinaturas' as never)
    .select('status, trial_ate')
    .eq('tenant_id', membro.tenant_id)
    .in('status', ['em_trial', 'ativa', 'em_atraso', 'suspensa'])
    .order('iniciada_em', { ascending: false }).limit(1).maybeSingle();
  const assin = aData as Assinatura | null;
  if (!assin || assin.status === 'ativa') return null;

  // Banner conforme status
  if (assin.status === 'em_trial' && assin.trial_ate) {
    const dias = Math.ceil((new Date(assin.trial_ate).getTime() - Date.now()) / (24 * 3600_000));
    if (dias > 3) return null; // so banner nos ultimos 3 dias
    return (
      <Aviso tom="atencao">
        <b>Trial termina em {dias <= 0 ? 'hoje' : `${dias} dia(s)`}.</b> Ative o pagamento para não perder acesso.
      </Aviso>
    );
  }
  if (assin.status === 'em_atraso') {
    return (
      <Aviso tom="atraso">
        <b>Sua assinatura está em atraso.</b> Regularize para evitar suspensão.
      </Aviso>
    );
  }
  if (assin.status === 'suspensa') {
    return (
      <Aviso tom="atraso">
        <b>Conta suspensa por falta de pagamento.</b> Regularize para reativar o acesso.
      </Aviso>
    );
  }
  return null;
}

function Aviso({ tom, children }: { tom: 'atencao' | 'atraso'; children: React.ReactNode }) {
  const cls = tom === 'atraso'
    ? 'bg-atraso-600 text-white'
    : 'bg-atencao-500 text-concreto-900';
  return (
    <div className={`${cls} nao-imprimir px-4 py-2 text-sm`}>
      <div className="mx-auto flex max-w-7xl items-center justify-between gap-4">
        <span>{children}</span>
        <Link href="/conta/assinatura" className="shrink-0 rounded-md bg-white/20 px-3 py-1 text-xs font-semibold hover:bg-white/30">
          Ver assinatura →
        </Link>
      </div>
    </div>
  );
}
