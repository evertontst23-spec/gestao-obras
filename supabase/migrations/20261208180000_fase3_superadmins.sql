-- ============================================================================
-- Fase 3 (adiantada): superadmins da plataforma
-- ============================================================================
-- Operadores da CAD (como SaaS) acessam o painel /admin para:
--   - listar tenants
--   - ver membros de cada tenant
--   - suspender/reativar
--   - impersonar (futuro)
--   - metricas de MRR, novos tenants, etc.
--
-- Essa papel e GLOBAL, nao por tenant. Fica em admin.superadmins separado
-- de admin.tenant_membros (que e por tenant).
--
-- As `create policy` abaixo usam DO block para checar existencia antes de
-- criar, para que a migracao seja idempotente sem precisar de DROP POLICY
-- (o Supabase MCP exige confirmacao interativa em DROP).
-- ============================================================================

create table if not exists admin.superadmins (
  usuario_id uuid primary key references public.perfis(id) on delete cascade,
  criado_em timestamptz not null default now(),
  criado_por uuid references public.perfis(id),
  observacao text
);

comment on table admin.superadmins is
  'Operadores da plataforma CAD. Veem e gerenciam TODOS os tenants. '
  'Contas criadas manualmente via Supabase Dashboard enquanto nao houver '
  'UI de convite de superadmin.';

alter table admin.superadmins enable row level security;

do $$ begin
  if not exists (select 1 from pg_policies where schemaname='admin' and tablename='superadmins' and policyname='superadmins_sel') then
    execute 'create policy superadmins_sel on admin.superadmins for select using (exists (select 1 from admin.superadmins s where s.usuario_id = auth.uid()))';
  end if;
end $$;

----------------------------------------------------------------------
-- Helper: eu sou superadmin?
----------------------------------------------------------------------
create or replace function admin._eh_superadmin()
  returns boolean
  language sql
  stable
  security definer
  set search_path to 'admin'
as $$
  select exists (select 1 from admin.superadmins where usuario_id = auth.uid());
$$;

grant execute on function admin._eh_superadmin() to authenticated;

----------------------------------------------------------------------
-- View agregada: resumo dos tenants para o painel superadmin
----------------------------------------------------------------------
create or replace view admin.v_tenants_resumo
  with (security_invoker = true)
as
  select t.id,
         t.nome,
         t.slug,
         t.cnpj,
         t.status,
         t.trial_ate,
         t.criado_em,
         (select count(*) from admin.tenant_membros tm where tm.tenant_id = t.id and tm.ativo) as membros_ativos,
         (select count(*) from public.funcionarios f where f.tenant_id = t.id and f.ativo) as funcionarios_ativos,
         (select count(*) from public.obras o where o.tenant_id = t.id) as obras,
         (select max(a.criado_em) from public.auditoria a where a.tenant_id = t.id) as ultima_atividade
    from admin.tenants t;

comment on view admin.v_tenants_resumo is
  'Resumo dos tenants para o painel superadmin. security_invoker = true '
  'para respeitar a RLS do caller (so superadmin ve todos).';

----------------------------------------------------------------------
-- Policies de superadmin em admin.tenants e admin.tenant_membros
----------------------------------------------------------------------
do $$ begin
  if not exists (select 1 from pg_policies where schemaname='admin' and tablename='tenants' and policyname='tenants_sel_superadmin') then
    execute 'create policy tenants_sel_superadmin on admin.tenants for select using (admin._eh_superadmin())';
  end if;
  if not exists (select 1 from pg_policies where schemaname='admin' and tablename='tenants' and policyname='tenants_ins_superadmin') then
    execute 'create policy tenants_ins_superadmin on admin.tenants for insert with check (admin._eh_superadmin())';
  end if;
  if not exists (select 1 from pg_policies where schemaname='admin' and tablename='tenants' and policyname='tenants_upd_superadmin') then
    execute 'create policy tenants_upd_superadmin on admin.tenants for update using (admin._eh_superadmin()) with check (admin._eh_superadmin())';
  end if;
  if not exists (select 1 from pg_policies where schemaname='admin' and tablename='tenant_membros' and policyname='tenant_membros_sel_superadmin') then
    execute 'create policy tenant_membros_sel_superadmin on admin.tenant_membros for select using (admin._eh_superadmin())';
  end if;
end $$;

----------------------------------------------------------------------
-- Seed: Everton como primeiro superadmin
----------------------------------------------------------------------
insert into admin.superadmins (usuario_id, observacao)
values ('aa85be0f-37b4-40bf-b7a5-b50d3a4b53e8', 'Criador do produto - superadmin inicial.')
on conflict (usuario_id) do nothing;
