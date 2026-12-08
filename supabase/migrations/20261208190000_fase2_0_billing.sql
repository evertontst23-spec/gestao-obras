-- ============================================================================
-- Fase 2.0: modelo de dados de billing
-- ============================================================================
-- Tabelas:
--   admin.planos            - catalogo de planos (preco mensal, limites)
--   admin.assinaturas       - assinatura ativa de cada tenant
--   admin.faturas           - historico de cobrancas
--   admin.aceites_termos    - registro LGPD de aceites de termos/privacidade
--
-- Nenhum lado de infra externa ainda; isso vem na Fase 2.2 (Asaas).
-- Os campos asaas_* ja estao previstos mas sao opcionais.
-- ============================================================================

----------------------------------------------------------------------
-- 1) admin.planos (catalogo)
----------------------------------------------------------------------
create table if not exists admin.planos (
  id              uuid primary key default gen_random_uuid(),
  slug            text unique not null,
  nome            text not null,
  descricao       text,
  preco_mensal_centavos integer not null, -- em centavos para evitar float
  preco_anual_centavos  integer,          -- opcional (desconto)
  moeda           text not null default 'BRL',
  limite_usuarios integer,                -- null = ilimitado
  limite_obras    integer,
  limite_funcionarios integer,
  recursos        jsonb not null default '{}'::jsonb, -- feature flags por plano
  ativo           boolean not null default true,
  visivel_no_signup boolean not null default true,
  ordem           integer not null default 0,
  criado_em       timestamptz not null default now()
);

create index if not exists planos_ativo_idx on admin.planos(ativo) where ativo;

alter table admin.planos enable row level security;

-- Todo autenticado pode LER planos visiveis (para mostrar na /signup e /conta)
do $$ begin
  if not exists (select 1 from pg_policies where schemaname='admin' and tablename='planos' and policyname='planos_sel') then
    execute 'create policy planos_sel on admin.planos for select using (ativo = true and visivel_no_signup = true or admin._eh_superadmin())';
  end if;
  if not exists (select 1 from pg_policies where schemaname='admin' and tablename='planos' and policyname='planos_adm') then
    execute 'create policy planos_adm on admin.planos for all using (admin._eh_superadmin()) with check (admin._eh_superadmin())';
  end if;
end $$;

----------------------------------------------------------------------
-- 2) admin.assinaturas
----------------------------------------------------------------------
create table if not exists admin.assinaturas (
  id              uuid primary key default gen_random_uuid(),
  tenant_id       uuid not null references admin.tenants(id) on delete cascade,
  plano_id        uuid not null references admin.planos(id),
  ciclo           text not null check (ciclo in ('mensal','anual')),
  status          text not null default 'em_trial'
                  check (status in ('em_trial','ativa','em_atraso','suspensa','cancelada','encerrada')),
  valor_centavos  integer not null,
  proxima_cobranca date,
  trial_ate       date,
  iniciada_em     timestamptz not null default now(),
  cancelada_em    timestamptz,
  motivo_cancelamento text,
  tentativas_cobranca integer not null default 0,
  -- Integracao externa (Asaas) - preenchido na Fase 2.2
  asaas_customer_id     text,
  asaas_subscription_id text,
  asaas_meta            jsonb not null default '{}'::jsonb,
  -- Um tenant pode ter N assinaturas no historico, mas apenas UMA ativa.
  constraint assinaturas_unica_ativa unique (tenant_id, status) deferrable initially deferred
);

create index if not exists assinaturas_tenant_idx on admin.assinaturas(tenant_id);
create index if not exists assinaturas_status_idx on admin.assinaturas(status);
create index if not exists assinaturas_prox_cob_idx on admin.assinaturas(proxima_cobranca)
  where status in ('ativa','em_atraso');

alter table admin.assinaturas enable row level security;

do $$ begin
  -- Membro admin do tenant ve a assinatura dele
  if not exists (select 1 from pg_policies where schemaname='admin' and tablename='assinaturas' and policyname='assinaturas_sel_tenant') then
    execute 'create policy assinaturas_sel_tenant on admin.assinaturas for select
             using (admin.tem_papel_no_tenant(tenant_id, ''admin'') or admin._eh_superadmin())';
  end if;
  -- Superadmin ou service_role mutam
  if not exists (select 1 from pg_policies where schemaname='admin' and tablename='assinaturas' and policyname='assinaturas_adm') then
    execute 'create policy assinaturas_adm on admin.assinaturas for all
             using (admin._eh_superadmin()) with check (admin._eh_superadmin())';
  end if;
end $$;

----------------------------------------------------------------------
-- 3) admin.faturas (historico de cobrancas)
----------------------------------------------------------------------
create table if not exists admin.faturas (
  id              uuid primary key default gen_random_uuid(),
  assinatura_id   uuid not null references admin.assinaturas(id) on delete cascade,
  tenant_id       uuid not null references admin.tenants(id) on delete cascade,
  competencia     date not null,  -- ex: 2026-12-01 = cobranca referente a dez/2026
  valor_centavos  integer not null,
  status          text not null default 'pendente'
                  check (status in ('pendente','paga','vencida','cancelada','estornada')),
  vencimento      date not null,
  paga_em         timestamptz,
  tentativas      integer not null default 0,
  asaas_charge_id text,
  asaas_meta      jsonb not null default '{}'::jsonb,
  link_pagamento  text,
  link_boleto     text,
  pdf_fatura_url  text,
  criado_em       timestamptz not null default now()
);

create index if not exists faturas_tenant_idx on admin.faturas(tenant_id, competencia desc);
create index if not exists faturas_status_idx on admin.faturas(status) where status in ('pendente','vencida');
create unique index if not exists faturas_asaas_charge_idx on admin.faturas(asaas_charge_id) where asaas_charge_id is not null;

alter table admin.faturas enable row level security;

do $$ begin
  if not exists (select 1 from pg_policies where schemaname='admin' and tablename='faturas' and policyname='faturas_sel_tenant') then
    execute 'create policy faturas_sel_tenant on admin.faturas for select
             using (admin.tem_papel_no_tenant(tenant_id, ''admin'',''financeiro'') or admin._eh_superadmin())';
  end if;
  if not exists (select 1 from pg_policies where schemaname='admin' and tablename='faturas' and policyname='faturas_adm') then
    execute 'create policy faturas_adm on admin.faturas for all
             using (admin._eh_superadmin()) with check (admin._eh_superadmin())';
  end if;
end $$;

----------------------------------------------------------------------
-- 4) admin.aceites_termos (LGPD / contratual)
----------------------------------------------------------------------
create table if not exists admin.aceites_termos (
  id              uuid primary key default gen_random_uuid(),
  usuario_id      uuid not null references public.perfis(id) on delete cascade,
  tenant_id       uuid references admin.tenants(id) on delete cascade,
  documento       text not null check (documento in ('termos_uso','privacidade','dpa')),
  versao          text not null,
  aceito_em       timestamptz not null default now(),
  ip              inet,
  user_agent      text,
  unique (usuario_id, documento, versao)
);

create index if not exists aceites_usuario_idx on admin.aceites_termos(usuario_id);

alter table admin.aceites_termos enable row level security;

do $$ begin
  if not exists (select 1 from pg_policies where schemaname='admin' and tablename='aceites_termos' and policyname='aceites_sel_meu') then
    execute 'create policy aceites_sel_meu on admin.aceites_termos for select
             using (usuario_id = auth.uid() or admin._eh_superadmin())';
  end if;
  if not exists (select 1 from pg_policies where schemaname='admin' and tablename='aceites_termos' and policyname='aceites_ins_meu') then
    execute 'create policy aceites_ins_meu on admin.aceites_termos for insert
             with check (usuario_id = auth.uid())';
  end if;
end $$;

----------------------------------------------------------------------
-- 5) Seed de planos iniciais (BRL, pensados para construtoras de pequeno/medio porte)
----------------------------------------------------------------------
insert into admin.planos (slug, nome, descricao, preco_mensal_centavos, preco_anual_centavos, limite_usuarios, limite_obras, limite_funcionarios, recursos, ordem)
values
  ('starter',
   'Starter',
   'Para construtora que esta comecando a estruturar a gestao. Tudo que precisa para 1 obra ativa e ate 10 funcionarios.',
   19900, 199000, -- R$ 199/mes ou R$ 1.990/ano (2 meses de desconto)
   5, 1, 10,
   jsonb_build_object('dp', true, 'financeiro', true, 'suprimentos', true, 'sst', false, 'medicoes', true),
   10),
  ('pro',
   'Pro',
   'Para construtora com equipe. Varias obras simultaneas, controle de DP, folha e integracao com bancos.',
   49900, 499000, -- R$ 499/mes ou R$ 4.990/ano
   20, 5, 50,
   jsonb_build_object('dp', true, 'financeiro', true, 'suprimentos', true, 'sst', true, 'medicoes', true, 'c6', true, 'flash', true),
   20),
  ('business',
   'Business',
   'Para construtoras acima de 50 funcionarios. Sem limite de obras, usuarios ilimitados, suporte prioritario.',
   99900, 999000, -- R$ 999/mes ou R$ 9.990/ano
   null, null, 200,
   jsonb_build_object('dp', true, 'financeiro', true, 'suprimentos', true, 'sst', true, 'medicoes', true, 'c6', true, 'flash', true, 'suporte_prio', true),
   30)
on conflict (slug) do nothing;

----------------------------------------------------------------------
-- 6) Helper: assinatura ativa do tenant
----------------------------------------------------------------------
create or replace function admin.assinatura_atual(p_tenant uuid)
  returns admin.assinaturas
  language sql stable security definer set search_path to 'admin'
as $$
  select * from admin.assinaturas
   where tenant_id = p_tenant
     and status in ('em_trial','ativa','em_atraso')
   order by iniciada_em desc
   limit 1;
$$;

grant execute on function admin.assinatura_atual(uuid) to authenticated;
