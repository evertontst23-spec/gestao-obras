'use client';
import { useState } from 'react';
import { criarClienteNavegador } from '@/lib/supabase/client';

type Plano = {
  slug: string;
  nome: string;
  preco_mensal_centavos: number;
  preco_anual_centavos: number | null;
};

type Etapa = 'inicio' | 'enviando' | 'sucesso' | 'erro';

// Slug a partir do nome: minuscula, remove acentos, espaços -> hifen.
function slugify(txt: string): string {
  return txt.normalize('NFD').replace(/[̀-ͯ]/g, '')
    .toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40);
}

export function FormSignup({ planos, planoPadrao }: { planos: Plano[]; planoPadrao: string }) {
  const sb = criarClienteNavegador();
  const [etapa, setEtapa] = useState<Etapa>('inicio');
  const [erro, setErro] = useState<string | null>(null);
  const [slugAuto, setSlugAuto] = useState('');

  async function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const email = String(f.get('email') ?? '').trim();
    const senha = String(f.get('senha') ?? '');
    const empresa = String(f.get('empresa') ?? '').trim();
    const nome = String(f.get('nome') ?? '').trim();
    const cnpj = (String(f.get('cnpj') ?? '').trim() || null);
    const telefone = (String(f.get('telefone') ?? '').trim() || null);
    const plano = String(f.get('plano') ?? planoPadrao);
    const ciclo = String(f.get('ciclo') ?? 'mensal');
    const aceiteTermos = f.get('aceite_termos') === 'on';
    const slug = slugify(empresa);

    setErro(null);
    if (!aceiteTermos) { setErro('Você precisa aceitar os termos de uso e a política de privacidade.'); return; }
    if (senha.length < 8) { setErro('A senha precisa ter ao menos 8 caracteres.'); return; }

    setEtapa('enviando');
    // 1) Cria usuario no auth
    const up = await sb.auth.signUp({ email, password: senha });
    if (up.error) {
      setErro(up.error.message === 'User already registered'
        ? 'Esse e-mail já está cadastrado. Faça login.'
        : up.error.message);
      setEtapa('erro'); return;
    }

    // 2) Login imediato (caso signUp nao autologue)
    if (!up.data.session) {
      const si = await sb.auth.signInWithPassword({ email, password: senha });
      if (si.error) { setErro(si.error.message); setEtapa('erro'); return; }
    }

    // 3) RPC cria tenant + perfil + membro + assinatura em uma transacao
    const rpc = await sb.schema('admin' as never).rpc('signup_criar_tenant' as never, {
      p_nome_tenant: empresa,
      p_slug_tenant: slug,
      p_nome_usuario: nome,
      p_plano_slug: plano,
      p_ciclo: ciclo,
      p_cnpj: cnpj,
      p_telefone: telefone,
      p_user_agent: typeof navigator !== 'undefined' ? navigator.userAgent.slice(0, 200) : null,
    } as never);

    const rpcErr = (rpc as { error?: { message: string } }).error;
    if (rpcErr) {
      setErro('Cadastro criado, mas falhou ao configurar a empresa: ' + rpcErr.message);
      setEtapa('erro'); return;
    }

    setEtapa('sucesso');
    setTimeout(() => { window.location.href = '/'; }, 800);
  }

  return (
    <form onSubmit={onSubmit} className="space-y-4 rounded-xl border border-concreto-200 bg-white p-6">
      <div>
        <label className="block text-xs font-semibold text-concreto-700">Nome da sua construtora</label>
        <input name="empresa" required onChange={(e) => setSlugAuto(slugify(e.target.value))}
          className="mt-1 w-full rounded-md border border-concreto-300 px-3 py-2" />
        {slugAuto && <p className="mt-1 font-mono text-[11px] text-concreto-500">URL: /t/{slugAuto}</p>}
      </div>

      <div className="grid grid-cols-2 gap-3">
        <div>
          <label className="block text-xs font-semibold text-concreto-700">Seu nome</label>
          <input name="nome" required className="mt-1 w-full rounded-md border border-concreto-300 px-3 py-2" />
        </div>
        <div>
          <label className="block text-xs font-semibold text-concreto-700">CNPJ (opcional)</label>
          <input name="cnpj" className="mt-1 w-full rounded-md border border-concreto-300 px-3 py-2 font-mono" placeholder="00.000.000/0000-00" />
        </div>
      </div>

      <div>
        <label className="block text-xs font-semibold text-concreto-700">E-mail (login)</label>
        <input name="email" type="email" required className="mt-1 w-full rounded-md border border-concreto-300 px-3 py-2" />
      </div>

      <div className="grid grid-cols-2 gap-3">
        <div>
          <label className="block text-xs font-semibold text-concreto-700">Senha (mín. 8 caracteres)</label>
          <input name="senha" type="password" minLength={8} required className="mt-1 w-full rounded-md border border-concreto-300 px-3 py-2" />
        </div>
        <div>
          <label className="block text-xs font-semibold text-concreto-700">Telefone (opcional)</label>
          <input name="telefone" className="mt-1 w-full rounded-md border border-concreto-300 px-3 py-2" placeholder="(81) 9 9999-9999" />
        </div>
      </div>

      <div>
        <label className="block text-xs font-semibold text-concreto-700">Plano</label>
        <select name="plano" defaultValue={planoPadrao} className="mt-1 w-full rounded-md border border-concreto-300 px-3 py-2">
          {planos.map((p) => (
            <option key={p.slug} value={p.slug}>
              {p.nome} — R$ {(p.preco_mensal_centavos / 100).toLocaleString('pt-BR', { minimumFractionDigits: 2 })}/mês
            </option>
          ))}
        </select>
        <p className="mt-1 text-xs text-concreto-500">14 dias grátis. Você escolhe a forma de pagamento quando o trial terminar.</p>
      </div>

      <div className="flex gap-4">
        <label className="flex items-center gap-2 text-sm">
          <input type="radio" name="ciclo" value="mensal" defaultChecked /> Mensal
        </label>
        <label className="flex items-center gap-2 text-sm">
          <input type="radio" name="ciclo" value="anual" /> Anual (2 meses grátis)
        </label>
      </div>

      <div className="flex items-start gap-2">
        <input id="ac" type="checkbox" name="aceite_termos" className="mt-1" />
        <label htmlFor="ac" className="text-xs text-concreto-700">
          Li e concordo com os <a href="/termos" target="_blank" className="text-sinal-700 underline">termos de uso</a> e a <a href="/privacidade" target="_blank" className="text-sinal-700 underline">política de privacidade</a>.
        </label>
      </div>

      {erro && <div className="rounded-md bg-atraso-50 px-3 py-2 text-sm text-atraso-700">{erro}</div>}
      {etapa === 'sucesso' && <div className="rounded-md bg-sinal-50 px-3 py-2 text-sm text-sinal-700">Pronto! Entrando no sistema...</div>}

      <button
        type="submit"
        disabled={etapa === 'enviando' || etapa === 'sucesso'}
        className="w-full rounded-md bg-sinal-500 py-3 font-semibold text-white hover:bg-sinal-600 disabled:opacity-50"
      >
        {etapa === 'enviando' ? 'Criando sua conta...' : 'Criar conta e começar o teste grátis'}
      </button>

      <p className="text-center text-sm text-concreto-500">
        Já tem conta? <a href="/login" className="text-sinal-700 hover:underline">Entrar</a>
      </p>
    </form>
  );
}
