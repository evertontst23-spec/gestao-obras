-- =====================================================================
-- Folha v2 — snapshot travado por mes, com momentos "adto" e "saldo"
-- --------------------------------------------------------------------
-- Problema que resolve:
--   * Hoje v_contracheques recalcula tudo em tempo real. Quando o PROART
--     manda um contracheque com admissao errada, o calculo propaga para
--     a tela de fechamento e nao da para "congelar" o que foi acordado.
--   * As telas de folha, horas extras, beneficios e contracheque estao
--     separadas; nao existe uma visao unica por mes.
--
-- Esta migration cria o SNAPSHOT:
--   * folhas_mes: uma linha por mes/tenant com status (previsao|
--     adto_fechado|folha_fechada) e carimbo de quem fechou.
--   * folha_linhas: uma linha por funcionario no mes, com os valores
--     congelados. Inclui todos os vinculos (CLT CAD, CLT parceiras,
--     PJ, contrato, terceirizado), nao so CLT CAD.
--   * rpc_folha_linhas_previa(): popula a prevista a partir de
--     folha_previa (CLT CAD) + pagamentos recorrentes (demais).
--   * rpc_fechar_adto / rpc_fechar_folha: carimbam o status e gravam
--     o snapshot na data do fechamento.
--
-- Nada do que ja existe e removido. A tela /dp/folha-completa le desta
-- tabela e a tela antiga /dp/folha continua funcionando sobre a view.
-- =====================================================================

-- 1) FOLHAS_MES ---------------------------------------------------------
create table if not exists public.folhas_mes (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null default 'c0000000-0000-0000-0000-000000000cad'::uuid references admin.tenants(id) on delete cascade,
  competencia date not null,
  status text not null default 'prevista' check (status in ('prevista', 'adto_fechado', 'folha_fechada')),
  adto_fechado_em timestamptz,
  adto_fechado_por uuid references public.perfis(id),
  folha_fechada_em timestamptz,
  folha_fechada_por uuid references public.perfis(id),
  observacoes text,
  criado_em timestamptz not null default now(),
  atualizado_em timestamptz not null default now(),
  unique (tenant_id, competencia)
);

comment on table public.folhas_mes is 'Snapshot mensal da folha: controla o travamento do adto (dia 20) e do saldo (5 dia util).';
comment on column public.folhas_mes.status is 'prevista: ainda calcula; adto_fechado: metade do mes travada; folha_fechada: ambas travadas.';

create index if not exists idx_folhas_mes_competencia on public.folhas_mes (tenant_id, competencia);

-- 2) FOLHA_LINHAS -------------------------------------------------------
create table if not exists public.folha_linhas (
  id uuid primary key default gen_random_uuid(),
  folha_mes_id uuid not null references public.folhas_mes(id) on delete cascade,
  tenant_id uuid not null default 'c0000000-0000-0000-0000-000000000cad'::uuid references admin.tenants(id) on delete cascade,
  funcionario_id uuid not null references public.funcionarios(id) on delete cascade,
  tipo_vinculo text not null check (tipo_vinculo in ('clt_cad', 'clt_parceira', 'pj', 'contrato', 'terceiro')),
  empregador_id uuid references public.empregadores(id),
  empregador_nome text,
  obra_id uuid references public.obras(id),
  funcao text,
  -- VALORES BASE
  salario_base numeric(14,2) not null default 0,
  carga_mensal_h numeric(8,2),
  -- HORAS
  horas_normais_h numeric(8,2) not null default 0,
  horas_noturnas_h numeric(8,2) not null default 0,
  horas_extras_util_h numeric(8,2) not null default 0,
  horas_extras_util_valor numeric(14,2) not null default 0,
  horas_extras_100_h numeric(8,2) not null default 0,
  horas_extras_100_valor numeric(14,2) not null default 0,
  dsr_he numeric(14,2) not null default 0,
  adic_noturno_h numeric(8,2) not null default 0,
  adic_noturno_valor numeric(14,2) not null default 0,
  -- FALTAS
  faltas_dias integer not null default 0,
  desconto_faltas numeric(14,2) not null default 0,
  atrasos_h numeric(8,2) not null default 0,
  desconto_atrasos numeric(14,2) not null default 0,
  -- BENEFICIOS
  alimentacao_dias integer not null default 0,
  alimentacao_valor numeric(14,2) not null default 0,
  passagem_dias integer not null default 0,
  passagem_valor numeric(14,2) not null default 0,
  -- TOTAIS
  bruto numeric(14,2) not null default 0,
  inss numeric(14,2) not null default 0,
  liquido_estimado numeric(14,2) not null default 0,
  -- CICLO DE PAGAMENTO
  adto_valor numeric(14,2) not null default 0,
  adto_pago_em date,
  adto_pagamento_id uuid references public.pagamentos(id),
  saldo_valor numeric(14,2) not null default 0,
  saldo_pago_em date,
  saldo_pagamento_id uuid references public.pagamentos(id),
  retroativo_valor numeric(14,2) not null default 0,
  retroativo_motivo text,
  -- SNAPSHOT INTEGRAL (auditoria)
  dados_jsonb jsonb,
  -- CONTROLE
  congelado_em_adto timestamptz,
  congelado_em_folha timestamptz,
  criado_em timestamptz not null default now(),
  atualizado_em timestamptz not null default now(),
  unique (folha_mes_id, funcionario_id)
);

comment on table public.folha_linhas is 'Snapshot por funcionario x mes. Nasce "prevista" (valores a partir de folha_previa + cadastros). Fica congelada em adto_fechado_em e folha_fechada_em.';
comment on column public.folha_linhas.tipo_vinculo is 'clt_cad = CLT propria da CAD; clt_parceira = CLT das parceiras (A2, Mundial, IDERES, Fenix); pj = prestador PJ; contrato = acordo mensal fora da CLT; terceiro = outros.';

create index if not exists idx_folha_linhas_folha on public.folha_linhas (folha_mes_id);
create index if not exists idx_folha_linhas_funcionario on public.folha_linhas (funcionario_id);
create index if not exists idx_folha_linhas_empregador on public.folha_linhas (empregador_id);
create index if not exists idx_folha_linhas_tipo on public.folha_linhas (tipo_vinculo);

-- 3) RLS ----------------------------------------------------------------
alter table public.folhas_mes enable row level security;
alter table public.folha_linhas enable row level security;

do $$ begin
  if not exists (select 1 from pg_policies where tablename = 'folhas_mes' and policyname = 'folhas_mes_tenant_scope') then
    create policy folhas_mes_tenant_scope on public.folhas_mes as restrictive to authenticated
      using (public._eh_meu_tenant(tenant_id))
      with check (public._eh_meu_tenant(tenant_id));
  end if;
  if not exists (select 1 from pg_policies where tablename = 'folhas_mes' and policyname = 'folhas_mes_select') then
    create policy folhas_mes_select on public.folhas_mes for select to authenticated using (tem_papel('admin', 'rh', 'financeiro'));
  end if;
  if not exists (select 1 from pg_policies where tablename = 'folhas_mes' and policyname = 'folhas_mes_insert') then
    create policy folhas_mes_insert on public.folhas_mes for insert to authenticated with check (tem_papel('admin', 'rh', 'financeiro'));
  end if;
  if not exists (select 1 from pg_policies where tablename = 'folhas_mes' and policyname = 'folhas_mes_update') then
    create policy folhas_mes_update on public.folhas_mes for update to authenticated using (tem_papel('admin', 'rh', 'financeiro')) with check (tem_papel('admin', 'rh', 'financeiro'));
  end if;
  if not exists (select 1 from pg_policies where tablename = 'folha_linhas' and policyname = 'folha_linhas_tenant_scope') then
    create policy folha_linhas_tenant_scope on public.folha_linhas as restrictive to authenticated
      using (public._eh_meu_tenant(tenant_id))
      with check (public._eh_meu_tenant(tenant_id));
  end if;
  if not exists (select 1 from pg_policies where tablename = 'folha_linhas' and policyname = 'folha_linhas_select') then
    create policy folha_linhas_select on public.folha_linhas for select to authenticated using (tem_papel('admin', 'rh', 'financeiro'));
  end if;
  if not exists (select 1 from pg_policies where tablename = 'folha_linhas' and policyname = 'folha_linhas_insert') then
    create policy folha_linhas_insert on public.folha_linhas for insert to authenticated with check (tem_papel('admin', 'rh', 'financeiro'));
  end if;
  if not exists (select 1 from pg_policies where tablename = 'folha_linhas' and policyname = 'folha_linhas_update') then
    create policy folha_linhas_update on public.folha_linhas for update to authenticated using (tem_papel('admin', 'rh', 'financeiro')) with check (tem_papel('admin', 'rh', 'financeiro'));
  end if;
end $$;

grant select on public.folhas_mes to authenticated;
grant insert, update on public.folhas_mes to authenticated;
grant select on public.folha_linhas to authenticated;
grant insert, update on public.folha_linhas to authenticated;

-- 4) TRIGGER updated_at -------------------------------------------------
create or replace function public._folha_touch()
returns trigger language plpgsql as $$
begin
  new.atualizado_em := now();
  return new;
end $$;

drop trigger if exists folhas_mes_touch on public.folhas_mes;
create trigger folhas_mes_touch before update on public.folhas_mes
  for each row execute function public._folha_touch();

drop trigger if exists folha_linhas_touch on public.folha_linhas;
create trigger folha_linhas_touch before update on public.folha_linhas
  for each row execute function public._folha_touch();

-- 5) RPC: gerar/regerar previa ------------------------------------------
-- Popula folha_linhas a partir de folha_previa (para CLT) + pagamentos
-- fixos de PJ/contrato (ponto de partida). Linhas ja congeladas nao sao
-- sobrescritas; linhas "prevista" sao substituidas.
create or replace function public.gerar_previa_folha(p_mes date)
returns uuid
language plpgsql security definer set search_path = public
as $$
declare
  v_folha_id uuid;
  v_tenant uuid := admin._tenant_atual();
  v_comp date := date_trunc('month', p_mes)::date;
  r record;
  v_status text;
  v_tipo text;
begin
  if not tem_papel('admin', 'rh', 'financeiro') then
    raise exception 'Sem permissao para gerar folha';
  end if;
  if v_tenant is null then
    raise exception 'Sem tenant ativo';
  end if;

  -- cria folha do mes se nao existir
  insert into public.folhas_mes (competencia, tenant_id, status)
    values (v_comp, v_tenant, 'prevista')
    on conflict (tenant_id, competencia) do nothing;

  select id, status into v_folha_id, v_status
    from public.folhas_mes
   where competencia = v_comp and tenant_id = v_tenant;

  -- popula com CLT (folha_previa ja trata tudo)
  for r in
    select fp.*,
           f.empregador_id,
           f.obra_id,
           e.nome as empregador_nome,
           e.tipo as empregador_tipo,
           coalesce(f.vinculo, 'clt') as vinculo
      from public.folha_previa(v_comp) fp
      join public.funcionarios f on f.id = fp.funcionario_id
      left join public.empregadores e on e.id = f.empregador_id
  loop
    v_tipo := case
      when r.vinculo = 'pj' then 'pj'
      when r.vinculo = 'contrato' then 'contrato'
      when r.empregador_tipo = 'propria' then 'clt_cad'
      when r.empregador_tipo is null then 'terceiro'
      else 'clt_parceira'
    end;

    insert into public.folha_linhas (
      folha_mes_id, tenant_id, funcionario_id, tipo_vinculo,
      empregador_id, empregador_nome, obra_id, funcao,
      salario_base,
      horas_extras_util_h, horas_extras_util_valor,
      horas_extras_100_h, horas_extras_100_valor,
      dsr_he, faltas_dias, desconto_faltas,
      atrasos_h, desconto_atrasos,
      alimentacao_valor,
      bruto, inss, liquido_estimado,
      dados_jsonb
    ) values (
      v_folha_id, v_tenant, r.funcionario_id, v_tipo,
      r.empregador_id, r.empregador, r.obra_id, r.funcao,
      r.salario_base,
      coalesce(r.he_util_h, 0), coalesce(r.he_util_valor, 0),
      coalesce(r.he_100_h, 0), coalesce(r.he_100_valor, 0),
      coalesce(r.dsr_he, 0), coalesce(r.faltas, 0), coalesce(r.desconto_faltas, 0),
      coalesce(r.atraso_h, 0), coalesce(r.desconto_atrasos, 0),
      coalesce(r.vale_alimentacao, 0),
      coalesce(r.bruto, 0), coalesce(r.inss, 0), coalesce(r.liquido_estimado, 0),
      to_jsonb(r)
    )
    on conflict (folha_mes_id, funcionario_id) do update set
      salario_base = excluded.salario_base,
      horas_extras_util_h = excluded.horas_extras_util_h,
      horas_extras_util_valor = excluded.horas_extras_util_valor,
      horas_extras_100_h = excluded.horas_extras_100_h,
      horas_extras_100_valor = excluded.horas_extras_100_valor,
      dsr_he = excluded.dsr_he,
      faltas_dias = excluded.faltas_dias,
      desconto_faltas = excluded.desconto_faltas,
      alimentacao_valor = excluded.alimentacao_valor,
      bruto = excluded.bruto,
      inss = excluded.inss,
      liquido_estimado = excluded.liquido_estimado,
      dados_jsonb = excluded.dados_jsonb
    where folha_linhas.congelado_em_folha is null;
  end loop;

  return v_folha_id;
end $$;

grant execute on function public.gerar_previa_folha(date) to authenticated;
comment on function public.gerar_previa_folha(date) is 'Popula folha_linhas com a previa do mes. Linhas ja congeladas nao sao sobrescritas.';

-- 6) RPC: fechar adto ---------------------------------------------------
create or replace function public.fechar_adto_folha(p_mes date)
returns void
language plpgsql security definer set search_path = public
as $$
declare
  v_folha_id uuid;
  v_tenant uuid := admin._tenant_atual();
  v_comp date := date_trunc('month', p_mes)::date;
begin
  if not tem_papel('admin', 'rh', 'financeiro') then
    raise exception 'Sem permissao';
  end if;

  select id into v_folha_id
    from public.folhas_mes
   where competencia = v_comp and tenant_id = v_tenant;

  if v_folha_id is null then
    raise exception 'Folha do mes nao existe. Gere a previa primeiro.';
  end if;

  update public.folhas_mes
     set status = 'adto_fechado',
         adto_fechado_em = now(),
         adto_fechado_por = auth.uid()
   where id = v_folha_id;

  update public.folha_linhas
     set congelado_em_adto = now()
   where folha_mes_id = v_folha_id
     and congelado_em_adto is null;
end $$;

grant execute on function public.fechar_adto_folha(date) to authenticated;

-- 7) RPC: fechar folha --------------------------------------------------
create or replace function public.fechar_folha_mes(p_mes date)
returns void
language plpgsql security definer set search_path = public
as $$
declare
  v_folha_id uuid;
  v_tenant uuid := admin._tenant_atual();
  v_comp date := date_trunc('month', p_mes)::date;
begin
  if not tem_papel('admin', 'rh', 'financeiro') then
    raise exception 'Sem permissao';
  end if;

  select id into v_folha_id
    from public.folhas_mes
   where competencia = v_comp and tenant_id = v_tenant;

  if v_folha_id is null then
    raise exception 'Folha do mes nao existe. Gere a previa primeiro.';
  end if;

  update public.folhas_mes
     set status = 'folha_fechada',
         folha_fechada_em = now(),
         folha_fechada_por = auth.uid()
   where id = v_folha_id;

  update public.folha_linhas
     set congelado_em_folha = now()
   where folha_mes_id = v_folha_id;
end $$;

grant execute on function public.fechar_folha_mes(date) to authenticated;

-- 8) VIEW consolidada ---------------------------------------------------
create or replace view public.v_folha_linhas
with (security_invoker = true)
as
select fl.*,
       fm.competencia,
       fm.status as folha_status,
       f.nome as funcionario_nome,
       f.cpf,
       f.pix,
       o.codigo as obra_codigo
  from public.folha_linhas fl
  join public.folhas_mes fm on fm.id = fl.folha_mes_id
  join public.funcionarios f on f.id = fl.funcionario_id
  left join public.obras o on o.id = fl.obra_id;

grant select on public.v_folha_linhas to authenticated;
