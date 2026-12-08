-- ============================================================================
-- Fase 1.1: tenant_id em todas as tabelas de negocio (public)
-- ============================================================================
-- Estrategia:
--   1) Para cada tabela de public que NAO e global, adiciona a coluna
--      tenant_id uuid com DEFAULT = CAD (tenant original). Com default, codigo
--      atual que faz INSERT sem passar tenant_id continua funcionando.
--   2) Backfill: UPDATE das linhas que ainda tem tenant_id NULL -> CAD.
--   3) ALTER COLUMN tenant_id SET NOT NULL.
--   4) Adiciona FK para admin.tenants(id) com ON DELETE RESTRICT.
--      (nao usamos CASCADE aqui para evitar apagar tenant por erro
--      derrubar toda a base operacional.)
--   5) Indice em (tenant_id) para suportar as policies RLS por tenant
--      que entram na Fase 1.2.
--
-- Tabelas GLOBAIS (sem tenant_id):
--   - feriados      (feriados nacionais sao compartilhados)
--   - perfis        (usuarios; relacao com tenant via admin.tenant_membros)
--   - push_subscriptions (pertence a um usuario; tenant vem via usuario)
--
-- A base atual tem ~23k linhas distribuidas em 72 tabelas; o backfill roda
-- em segundos. Em producao com base grande, a estrategia seria diferente
-- (adicionar coluna NULL, backfill em batches, depois NOT NULL).
-- ============================================================================

do $$
declare
  globais text[] := array['feriados', 'perfis', 'push_subscriptions'];
  tenant_cad uuid := 'c0000000-0000-0000-0000-000000000cad';
  rec record;
  nome_fk text;
  nome_idx text;
begin
  for rec in
    select table_name
      from information_schema.tables
     where table_schema = 'public'
       and table_type = 'BASE TABLE'
       and table_name <> all(globais)
     order by table_name
  loop
    -- Pula tabelas que ja tem tenant_id (idempotencia)
    if exists (select 1 from information_schema.columns
                where table_schema='public' and table_name=rec.table_name and column_name='tenant_id') then
      raise notice '>> % ja tem tenant_id, pulando', rec.table_name;
      continue;
    end if;

    raise notice '>> processando %', rec.table_name;

    -- 1) Adiciona a coluna com default = CAD
    execute format(
      'alter table public.%I add column tenant_id uuid not null default %L',
      rec.table_name, tenant_cad
    );

    -- 2) Backfill para linhas existentes (ja ficaram CAD por causa do default,
    --    mas garantimos aqui caso algum insert disparado por trigger escape).
    execute format('update public.%I set tenant_id = %L where tenant_id is null', rec.table_name, tenant_cad);

    -- 3) NOT NULL ja foi aplicado no passo 1 (via default) - skip.

    -- 4) FK para admin.tenants
    nome_fk := rec.table_name || '_tenant_id_fkey';
    execute format(
      'alter table public.%I add constraint %I foreign key (tenant_id) references admin.tenants(id) on delete restrict',
      rec.table_name, nome_fk
    );

    -- 5) Indice
    nome_idx := rec.table_name || '_tenant_id_idx';
    execute format(
      'create index if not exists %I on public.%I (tenant_id)',
      nome_idx, rec.table_name
    );
  end loop;
end $$;

----------------------------------------------------------------------
-- Verificacao pos-migracao: nenhuma tabela nao-global ficou sem tenant_id
----------------------------------------------------------------------
do $$
declare
  globais text[] := array['feriados', 'perfis', 'push_subscriptions'];
  faltam int;
begin
  select count(*) into faltam
    from information_schema.tables t
   where t.table_schema='public'
     and t.table_type='BASE TABLE'
     and t.table_name <> all(globais)
     and not exists (
       select 1 from information_schema.columns c
        where c.table_schema='public' and c.table_name=t.table_name
          and c.column_name='tenant_id'
     );
  if faltam > 0 then
    raise exception 'ATENCAO: % tabelas ficaram sem tenant_id', faltam;
  end if;
  raise notice 'OK: todas as tabelas nao-globais tem tenant_id';
end $$;
