-- Fase 0: helpers de MFA para o produto exigir / incentivar MFA em contas
-- com mais risco (admin, financeiro, rh). Habilitar MFA no projeto Supabase
-- e um pre-requisito: Dashboard -> Auth -> Providers -> MFA -> On.
--
-- Estas funcoes NAO BLOQUEIAM ninguem ainda. Elas apenas existem para que
-- a UI consulte e, no futuro, uma policy possa exigir 'aal2' em tabelas
-- muito sensiveis (ex: contracheques).

----------------------------------------------------------------------
-- meu_aal() -> 'aal1' | 'aal2' | NULL
-- Fonte: o JWT do Supabase carrega a claim `aal` quando MFA esta ativado.
--   aal1 = senha ok, MFA ainda nao usado
--   aal2 = senha + segundo fator ok
----------------------------------------------------------------------
create or replace function public.meu_aal()
  returns text
  language sql
  stable
  security definer
  set search_path to 'public', 'auth'
as $$
  select nullif(coalesce(
    current_setting('request.jwt.claims', true)::jsonb ->> 'aal',
    ''
  ), '');
$$;

grant execute on function public.meu_aal() to authenticated;

----------------------------------------------------------------------
-- mfa_exigido_para_meu_papel() -> bool
-- Convencao: hoje, todo papel 'admin' deveria estar em aal2. Os demais
-- papeis sao opcionais. Esta regra mora aqui para ser facil de evoluir.
----------------------------------------------------------------------
create or replace function public.mfa_exigido_para_meu_papel()
  returns boolean
  language sql
  stable
  security definer
  set search_path to 'public'
as $$
  select exists (
    select 1 from perfis p
     where p.id = auth.uid() and p.papel = 'admin' and p.ativo
  );
$$;

grant execute on function public.mfa_exigido_para_meu_papel() to authenticated;

----------------------------------------------------------------------
-- minha_situacao_mfa() -> jsonb
-- Agrega estado para a UI. Nao expoe os codigos nem factor id.
----------------------------------------------------------------------
create or replace function public.minha_situacao_mfa()
  returns jsonb
  language sql
  stable
  security definer
  set search_path to 'public', 'auth'
as $$
  select jsonb_build_object(
    'aal',       public.meu_aal(),
    'exigido',   public.mfa_exigido_para_meu_papel(),
    'ativo',     exists (select 1 from auth.mfa_factors f
                           where f.user_id = auth.uid()
                             and f.status = 'verified')
  );
$$;

grant execute on function public.minha_situacao_mfa() to authenticated;
