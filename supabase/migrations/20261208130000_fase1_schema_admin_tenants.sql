-- ============================================================================
-- Fase 1.0 da profissionalizacao: schema `admin` + modelo de tenants
-- ============================================================================
-- Esta migracao e PARALELA ao modelo atual (perfis.papel global).
-- Nao altera nenhuma tabela existente, nao quebra nada.
-- O que faz:
--   1) Cria schema `admin` para tabelas da plataforma (fora do `public` de negocio).
--   2) Define `admin.tenants` e `admin.tenant_membros`.
--   3) Insere o tenant "Construtora CAD" representando a operacao atual.
--   4) Associa todos os perfis existentes como membros desse tenant,
--      preservando o papel que ja tinham.
--   5) Helpers: `admin._tenant_atual()`, `admin._meus_tenants()`,
--      `admin.tem_papel_no_tenant(tenant_id, papel)`.
--
-- Fases seguintes:
--   1.1 - adicionar `tenant_id` em todas as 72 tabelas de negocio
--   1.2 - reescrever RLS por tenant
--   1.3 - RPCs e middleware passam tenant_id no contexto
--   1.4 - testes pgTAP de isolamento entre tenants A e B
-- ============================================================================

----------------------------------------------------------------------
-- 1) Schema
----------------------------------------------------------------------
create schema if not exists admin;

comment on schema admin is
  'Metadados da plataforma SaaS: tenants (empresas assinantes), planos, '
  'assinaturas, faturas, superadmin. NAO contem dados operacionais dos '
  'tenants - esses estao em `public`.';

grant usage on schema admin to authenticated;

----------------------------------------------------------------------
-- 2) Tabela admin.tenants
--    Cada linha = uma empresa cliente (ou a propria CAD).
----------------------------------------------------------------------
create table if not exists admin.tenants (
  id          uuid primary key default gen_random_uuid(),
  nome        text not null,
  cnpj        text,
  slug        text unique, -- usado em urls customizadas no futuro (ex: /t/cad)
  status      text not null default 'ativo'
              check (status in ('ativo', 'em_trial', 'suspenso', 'cancelado')),
  trial_ate   date,
  criado_em   timestamptz not null default now(),
  atualizado_em timestamptz not null default now(),
  -- Configuracoes do tenant em jsonb para nao criar coluna a cada parametro novo
  configuracoes jsonb not null default '{}'::jsonb
);

create index if not exists tenants_status_idx on admin.tenants(status);
create index if not exists tenants_slug_idx on admin.tenants(slug);

comment on table admin.tenants is
  'Empresas assinantes da plataforma. Cada linha e um cliente comercial '
  'com dados isolados (ver `tenant_id` nas tabelas de `public`).';

----------------------------------------------------------------------
-- 3) Tabela admin.tenant_membros
--    Liga perfis a tenants + define o papel DENTRO DO TENANT.
--    Um mesmo usuario pode pertencer a varios tenants (ex: consultor que
--    atende 3 construtoras).
----------------------------------------------------------------------
create table if not exists admin.tenant_membros (
  tenant_id   uuid not null references admin.tenants(id) on delete cascade,
  usuario_id  uuid not null references public.perfis(id) on delete cascade,
  papel       text not null, -- 'admin' | 'engenheiro' | 'rh' | ... (mesmos valores de perfis.papel)
  ativo       boolean not null default true,
  convidado_em timestamptz not null default now(),
  convidado_por uuid references public.perfis(id),
  primary key (tenant_id, usuario_id)
);

create index if not exists tenant_membros_usuario_idx
  on admin.tenant_membros(usuario_id) where ativo;
create index if not exists tenant_membros_papel_idx
  on admin.tenant_membros(tenant_id, papel) where ativo;

comment on table admin.tenant_membros is
  'Associacao usuario <-> tenant + papel dentro dele. Substitui o '
  'perfis.papel global (que fica paralelo durante a migracao).';

----------------------------------------------------------------------
-- 4) Seed: tenant "Construtora CAD" + membros existentes
----------------------------------------------------------------------
-- UUID fixo para a CAD - referenciado em outras migracoes para backfill.
-- Qualquer coisa que precise identificar "o tenant da operacao original"
-- usa este UUID.
insert into admin.tenants (id, nome, cnpj, slug, status, configuracoes)
values (
  'c0000000-0000-0000-0000-000000000cad'::uuid,
  'Construtora CAD',
  null,
  'cad',
  'ativo',
  jsonb_build_object(
    'tenant_original', true,
    'observacao', 'Tenant original criado na migracao Fase 1.0.'
  )
)
on conflict (id) do nothing;

-- Associa TODOS os perfis existentes a este tenant, preservando papel e status.
insert into admin.tenant_membros (tenant_id, usuario_id, papel, ativo)
select 'c0000000-0000-0000-0000-000000000cad'::uuid, id, papel, ativo
  from public.perfis
 where id is not null
on conflict (tenant_id, usuario_id) do nothing;

----------------------------------------------------------------------
-- 5) Helpers
----------------------------------------------------------------------

-- admin._meus_tenants()
-- Lista os tenant_id que o usuario logado tem acesso ativo.
create or replace function admin._meus_tenants()
  returns setof uuid
  language sql
  stable
  security definer
  set search_path to 'admin', 'public'
as $$
  select tenant_id
    from admin.tenant_membros
   where usuario_id = auth.uid() and ativo;
$$;

grant execute on function admin._meus_tenants() to authenticated;

-- admin._tenant_atual()
-- Devolve o tenant_id que a request esta operando. Resolve na ordem:
--   1. JWT claim `tenant_id` (quando o middleware passar no futuro)
--   2. header `x-tenant-id` (fallback para scripts de CI)
--   3. UNICO tenant do usuario (caso tenha so um)
--   4. NULL (usuario nao tem nenhum tenant; chamadas protegidas falham)
create or replace function admin._tenant_atual()
  returns uuid
  language plpgsql
  stable
  security definer
  set search_path to 'admin', 'public'
as $$
declare
  v_jwt uuid;
  v_header uuid;
  v_unico uuid;
begin
  -- 1) JWT claim
  begin
    v_jwt := nullif(coalesce(
      current_setting('request.jwt.claims', true)::jsonb ->> 'tenant_id', ''
    ), '')::uuid;
  exception when others then v_jwt := null; end;
  if v_jwt is not null and exists (select 1 from admin._meus_tenants() t where t = v_jwt) then
    return v_jwt;
  end if;

  -- 2) Header customizado
  begin
    v_header := nullif(coalesce(
      current_setting('request.headers', true)::jsonb ->> 'x-tenant-id', ''
    ), '')::uuid;
  exception when others then v_header := null; end;
  if v_header is not null and exists (select 1 from admin._meus_tenants() t where t = v_header) then
    return v_header;
  end if;

  -- 3) Unico tenant do usuario (90% dos casos nos proximos meses)
  select tenant_id into v_unico
    from admin.tenant_membros
   where usuario_id = auth.uid() and ativo
   limit 2;
  if found then
    -- Se tem mais de um, precisa escolher explicitamente via JWT/header
    if (select count(*) from admin.tenant_membros
         where usuario_id = auth.uid() and ativo) = 1 then
      return v_unico;
    end if;
  end if;

  return null;
end $$;

grant execute on function admin._tenant_atual() to authenticated;

-- admin.tem_papel_no_tenant(tenant_id, VARIADIC papeis)
-- Checa se o usuario logado tem UM dos papeis dados no tenant dado.
create or replace function admin.tem_papel_no_tenant(p_tenant uuid, variadic p_papeis text[])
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
       and papel = any(p_papeis)
  );
$$;

grant execute on function admin.tem_papel_no_tenant(uuid, text[]) to authenticated;

----------------------------------------------------------------------
-- 6) RLS em admin.tenants e admin.tenant_membros
--    - Um usuario so ve/edita os tenants dos quais e membro.
--    - Superadmin (futuro) vera tudo. Por ora, service_role.
----------------------------------------------------------------------
alter table admin.tenants enable row level security;
alter table admin.tenant_membros enable row level security;

-- SELECT: ve tenants onde e membro ativo
create policy tenants_sel on admin.tenants
  for select
  using (id in (select admin._meus_tenants()));

-- INSERT/UPDATE/DELETE em tenants: apenas superadmin (service_role por ora)
-- (nenhuma policy ativa = bloqueia tudo que nao seja service_role)

-- SELECT em tenant_membros: ve quem e meu colega no mesmo tenant
create policy tenant_membros_sel on admin.tenant_membros
  for select
  using (tenant_id in (select admin._meus_tenants()));

-- INSERT em tenant_membros: admin do tenant pode adicionar
create policy tenant_membros_ins on admin.tenant_membros
  for insert
  with check (admin.tem_papel_no_tenant(tenant_id, 'admin'));

-- UPDATE em tenant_membros: admin do tenant pode mudar papel/ativo
create policy tenant_membros_upd on admin.tenant_membros
  for update
  using (admin.tem_papel_no_tenant(tenant_id, 'admin'))
  with check (admin.tem_papel_no_tenant(tenant_id, 'admin'));

-- DELETE: nao via SDK. Para desligar, usa ativo=false.
