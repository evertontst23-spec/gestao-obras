-- ============================================================================
-- Fase 1.2: RLS por tenant (restrictive policies)
-- ============================================================================
-- Estrategia:
--   Em Postgres RLS, policies PERMISSIVE sao OR-adas (uma delas basta)
--   e policies RESTRICTIVE sao AND-adas (TODAS precisam passar).
--
--   As policies de papel que ja existem (ex.: contracheques_sel que exige
--   papel in admin/rh/financeiro) sao PERMISSIVE e continuam valendo.
--
--   Adicionamos aqui, EM CIMA de cada tabela com tenant_id, UMA policy
--   RESTRICTIVE que exige que o tenant_id da linha pertenca ao usuario.
--
--   Resultado: para ler/escrever uma linha, o usuario precisa:
--     (1) passar na policy de papel (ja existe)  E
--     (2) ser membro ativo do tenant da linha    (nova policy restrictive)
--
--   Isso corrige o bloqueador #1 do roadmap: hoje se um usuario de outro
--   tenant entrasse no sistema, veria dados do CAD. Depois desta migracao,
--   nao ve, porque a policy restritiva veta.
--
--   OBS: como hoje so existe 1 tenant (CAD) e todos os 7 usuarios sao
--   membros dele, NENHUMA requisicao atual passa a falhar. A mudanca e
--   invisivel enquanto nao criarmos um 2o tenant.
-- ============================================================================

----------------------------------------------------------------------
-- Helper public._eh_meu_tenant(tenant_id) -> bool
-- Pergunta: o usuario logado e membro ATIVO desse tenant?
----------------------------------------------------------------------
create or replace function public._eh_meu_tenant(p_tenant uuid)
  returns boolean
  language sql
  stable
  security definer
  set search_path to 'admin', 'public'
as $$
  select exists (
    select 1 from admin.tenant_membros
     where usuario_id = auth.uid()
       and tenant_id = p_tenant
       and ativo
  );
$$;

grant execute on function public._eh_meu_tenant(uuid) to authenticated;

----------------------------------------------------------------------
-- Aplica a policy restrictiva em todas as tabelas com tenant_id
----------------------------------------------------------------------
do $$
declare
  rec record;
  nome_pol text;
begin
  for rec in
    select c.table_name
      from information_schema.columns c
     where c.table_schema='public'
       and c.column_name='tenant_id'
       and exists (select 1 from information_schema.tables t
                    where t.table_schema='public' and t.table_name=c.table_name
                      and t.table_type='BASE TABLE')
     order by c.table_name
  loop
    nome_pol := rec.table_name || '_tenant_scope';

    -- Idempotencia: se a policy ja existe, pula.
    if exists (select 1 from pg_policies
                where schemaname='public' and tablename=rec.table_name and policyname=nome_pol) then
      continue;
    end if;

    -- Policy RESTRICTIVE para TODOS os comandos (SELECT/INSERT/UPDATE/DELETE).
    --   USING    = aplica em SELECT/UPDATE/DELETE (a linha precisa ter tenant meu)
    --   WITH CHECK = aplica em INSERT/UPDATE (o tenant_id do que escrevo precisa ser meu)
    execute format(
      'create policy %I on public.%I as restrictive for all to authenticated using (public._eh_meu_tenant(tenant_id)) with check (public._eh_meu_tenant(tenant_id))',
      nome_pol, rec.table_name
    );
  end loop;
end $$;

----------------------------------------------------------------------
-- Verificacao: todas as tabelas com tenant_id tem a policy restritiva
----------------------------------------------------------------------
do $$
declare faltam int;
begin
  select count(*) into faltam
    from information_schema.columns c
   where c.table_schema='public'
     and c.column_name='tenant_id'
     and exists (select 1 from information_schema.tables t
                  where t.table_schema='public' and t.table_name=c.table_name and t.table_type='BASE TABLE')
     and not exists (select 1 from pg_policies p
                      where p.schemaname='public' and p.tablename=c.table_name
                        and p.policyname = c.table_name || '_tenant_scope');
  if faltam > 0 then
    raise exception 'ATENCAO: % tabelas com tenant_id ficaram SEM policy restritiva', faltam;
  end if;
end $$;
