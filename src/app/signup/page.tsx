import { criarClienteServidor } from '@/lib/supabase/server';
import { redirect } from 'next/navigation';
import { FormSignup } from './FormSignup';

export const metadata = { title: 'Cadastro — CAD Gestão de Obras' };

type Plano = {
  id: string;
  slug: string;
  nome: string;
  descricao: string | null;
  preco_mensal_centavos: number;
  preco_anual_centavos: number | null;
  limite_usuarios: number | null;
  limite_obras: number | null;
  limite_funcionarios: number | null;
  recursos: Record<string, boolean>;
  ordem: number;
};

export default async function SignupPage({ searchParams }: { searchParams: Promise<{ plano?: string }> }) {
  const supabase = await criarClienteServidor();
  // Se ja esta logado em um tenant, manda pro app
  const { data: sess } = await supabase.auth.getClaims();
  if (sess?.claims?.sub) redirect('/');

  const planoReq = (await searchParams).plano;
  const r = await supabase
    .schema('admin' as never)
    .from('planos' as never)
    .select('*')
    .eq('ativo', true)
    .eq('visivel_no_signup', true)
    .order('ordem');
  const planos = (((r as { data: unknown }).data ?? []) as Plano[]);
  const planoPadrao = planos.find((p) => p.slug === planoReq)?.slug ?? planos[1]?.slug ?? planos[0]?.slug ?? 'pro';

  return (
    <div className="min-h-screen bg-concreto-50">
      <header className="border-b border-concreto-200 bg-white">
        <div className="mx-auto max-w-5xl px-4 py-4">
          <a href="/" className="text-lg font-bold text-concreto-900">CAD Gestão de Obras</a>
        </div>
      </header>
      <main className="mx-auto grid max-w-5xl gap-8 px-4 py-10 md:grid-cols-5">
        <section className="md:col-span-3">
          <h1 className="mb-2 text-3xl font-extrabold text-concreto-900">Teste grátis por 14 dias</h1>
          <p className="mb-6 text-concreto-600">
            Crie a conta da sua construtora em 2 minutos. Sem cartão de crédito agora — você escolhe o plano no fim do trial.
          </p>
          <FormSignup planos={planos} planoPadrao={planoPadrao} />
        </section>
        <aside className="md:col-span-2">
          <div className="sticky top-4 rounded-xl border border-concreto-200 bg-white p-5">
            <h2 className="mb-3 text-sm font-semibold text-concreto-700">Nossos planos</h2>
            <ul className="space-y-3 text-sm">
              {planos.map((p) => (
                <li key={p.id} className="border-b border-concreto-100 pb-3 last:border-0 last:pb-0">
                  <div className="flex items-baseline justify-between">
                    <span className="font-semibold">{p.nome}</span>
                    <span className="font-mono text-concreto-900">
                      R$ {(p.preco_mensal_centavos / 100).toLocaleString('pt-BR', { minimumFractionDigits: 2 })}<span className="text-xs text-concreto-500">/mês</span>
                    </span>
                  </div>
                  <p className="mt-1 text-xs text-concreto-500">{p.descricao}</p>
                  <p className="mt-1 text-xs text-concreto-600">
                    {p.limite_usuarios ? `Até ${p.limite_usuarios} usuários` : 'Usuários ilimitados'} · {p.limite_obras ? `${p.limite_obras} obra(s)` : 'Obras ilimitadas'} · {p.limite_funcionarios ? `${p.limite_funcionarios} funcionários` : 'Func. ilimitados'}
                  </p>
                </li>
              ))}
            </ul>
            <p className="mt-4 text-xs text-concreto-500">
              Todos os planos incluem backup diário, suporte por e-mail e acesso completo aos módulos de obra, DP, financeiro e suprimentos.
            </p>
          </div>
        </aside>
      </main>
      <footer className="border-t border-concreto-200 bg-white py-6 text-center text-xs text-concreto-500">
        Ao criar a conta você concorda com os <a href="/termos" className="text-sinal-700 hover:underline">termos de uso</a> e a <a href="/privacidade" className="text-sinal-700 hover:underline">política de privacidade</a>.
      </footer>
    </div>
  );
}
