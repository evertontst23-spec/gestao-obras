-- ============================================================================
-- Fase 2.1 (fix): libera leitura de admin.planos para anon no /signup
-- ============================================================================
-- A pagina /signup e publica (nao-logada). Precisa ler admin.planos para
-- mostrar os cards de plano a quem esta se cadastrando. A policy existente
-- so cobre 'authenticated'; adicionamos uma policy para 'anon'.
--
-- OBS: apenas planos com ativo=true AND visivel_no_signup=true sao expostos.
-- ============================================================================

grant usage on schema admin to anon;
grant select on admin.planos to anon;

do $$ begin
  if not exists (select 1 from pg_policies where schemaname='admin' and tablename='planos' and policyname='planos_sel_anon') then
    execute 'create policy planos_sel_anon on admin.planos for select to anon using (ativo = true and visivel_no_signup = true)';
  end if;
end $$;
