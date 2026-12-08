import { obterSessao } from '@/lib/sessao';
import { Navegacao } from '@/components/Navegacao';
import { BannerAssinatura } from '@/components/BannerAssinatura';
import { sair } from '@/app/login/acoes';

export const dynamic = 'force-dynamic';

export default async function LayoutApp({ children }: { children: React.ReactNode }) {
  const { supabase, perfil } = await obterSessao();
  const { count } = await supabase.from('notificacoes').select('id', { count: 'exact', head: true }).eq('lida', false);
  return (
    <div data-tema={perfil.tema ?? 'claro'} className="min-h-screen">
      <BannerAssinatura />
      <Navegacao papel={perfil.papel} nome={perfil.nome} usuarioId={perfil.id} naoLidas={count ?? 0} sair={sair} tema={perfil.tema} />
      <main className={`px-4 pb-24 pt-5 md:px-10 md:pb-12 md:pt-8 ${perfil.tema === 'cad' ? 'transition-[margin] duration-200 md:ml-[var(--menu-w,264px)]' : 'md:ml-60'}`}>
        <div className="mx-auto max-w-7xl">{children}</div>
      </main>
    </div>
  );
}
