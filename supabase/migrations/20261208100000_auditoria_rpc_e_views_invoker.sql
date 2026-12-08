-- Fase 0 da profissionalizacao:
--   1) RPC auxiliar para popular o filtro de tabelas na pagina /auditoria.
--   2) Auditoria das views publicas que ainda nao estao marcadas como
--      SECURITY INVOKER (a migracao 20261204170000 corrigiu as mais criticas;
--      esta aqui apenas DOCUMENTA quais ainda nao foram verificadas e deixa
--      um helper de listagem).
--
-- Nao altera nenhuma view silenciosamente. O resultado da consulta de
-- auditoria vira input para uma proxima migracao especifica de cada view.

----------------------------------------------------------------------
-- 1) RPC: lista as tabelas distintas presentes na tabela `auditoria`
----------------------------------------------------------------------
create or replace function public.auditoria_tabelas_distintas()
  returns table(tabela text, n bigint)
  language sql
  stable
  security definer
  set search_path to 'public'
as $$
  -- Somente admins veem a lista de tabelas auditadas
  select tabela, count(*)::bigint as n
    from auditoria
   where tem_papel('admin')
   group by tabela
   order by count(*) desc, tabela;
$$;

grant execute on function public.auditoria_tabelas_distintas() to authenticated;

----------------------------------------------------------------------
-- 2) Helper: lista views publicas e marca as que NAO sao security_invoker
----------------------------------------------------------------------
-- Uso: `select * from _views_security_status();` no SQL editor.
--      Toda view com `invoker = false` precisa ser revisada: uma view
--      sem SECURITY INVOKER roda com privilegios do DEFINER e pode
--      vazar dados que a RLS bloqueria para o usuario que a consulta.
create or replace function public._views_security_status()
  returns table(view_name text, invoker boolean)
  language sql
  stable
  security definer
  set search_path to 'public'
as $$
  select c.relname::text as view_name,
         coalesce(
           (select bool_or(option_value::boolean)
              from pg_options_to_table(c.reloptions)
             where option_name = 'security_invoker'),
           false
         ) as invoker
    from pg_class c
    join pg_namespace n on n.oid = c.relnamespace
   where n.nspname = 'public'
     and c.relkind = 'v'
   order by invoker, c.relname;
$$;

grant execute on function public._views_security_status() to authenticated;
