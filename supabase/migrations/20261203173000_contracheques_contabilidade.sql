-- Tabela de contracheques recebidos da contabilidade.
--
-- Guarda os valores detalhados de cada contracheque (horas normais, extras,
-- adicional noturno, salário-família, atestado, INSS, etc.) para conferência
-- com o que foi pago no adiantamento e com o cadastro do sistema.
--
-- O objetivo NÃO é calcular folha aqui (quem calcula é a contabilidade) — é
-- registrar o que veio no contracheque para conferência e para exibir a aba
-- "Contracheques" dentro de DP, com o saldo real a pagar no fechamento.

create table if not exists contracheques (
  id uuid primary key default gen_random_uuid(),
  funcionario_id uuid not null references funcionarios(id) on delete cascade,
  competencia date not null, -- sempre dia 1 do mês (ex.: 2026-11-01)
  admissao_contracheque date, -- data que veio impressa no contracheque
  codigo_contab int, -- código sequencial do contracheque (12, 13, 14…)

  -- Vencimentos (horas e valores extraídos dos códigos 1, 2, 170, 250, 26, 854, 995, 8697)
  horas_normais_h numeric(10,2) default 0, -- cód. 1 (em horas decimais, ex. 190:40 = 190.67)
  horas_normais_v numeric(14,2) default 0,
  horas_noturnas_h numeric(10,2) default 0, -- cód. 2 (vigia)
  horas_noturnas_v numeric(14,2) default 0,
  horas_extras_h numeric(10,2) default 0, -- cód. 170 (HE 70%)
  horas_extras_v numeric(14,2) default 0,
  reflexo_extras_v numeric(14,2) default 0, -- cód. 250 (reflexo DSR)
  adicional_noturno_h numeric(10,2) default 0, -- cód. 26
  adicional_noturno_v numeric(14,2) default 0,
  reflexo_adic_noturno_v numeric(14,2) default 0, -- cód. 854
  salario_familia_v numeric(14,2) default 0, -- cód. 995
  atestado_h numeric(10,2) default 0, -- cód. 8697 (horas afast. p/doença)
  atestado_v numeric(14,2) default 0,
  outros_vencimentos_v numeric(14,2) default 0, -- qualquer outro código não mapeado

  -- Rescisão (se for contracheque de rescisão)
  rescisao boolean default false,
  saldo_salario_v numeric(14,2) default 0,
  decimo_rescisao_v numeric(14,2) default 0,
  ferias_rescisao_v numeric(14,2) default 0,
  terco_ferias_rescisao_v numeric(14,2) default 0,
  descontos_rescisao_v numeric(14,2) default 0, -- adto 13º, outros descontos de rescisão

  -- Descontos
  inss_pct numeric(6,4) default 0, -- ex. 7.66
  inss_v numeric(14,2) default 0,
  irrf_pct numeric(6,4) default 0,
  irrf_v numeric(14,2) default 0,
  outros_descontos_v numeric(14,2) default 0,

  -- Totais (como vieram no PDF)
  total_vencimentos_v numeric(14,2) not null default 0,
  total_descontos_v numeric(14,2) not null default 0,
  liquido_v numeric(14,2) not null default 0,

  -- Bases
  base_inss_v numeric(14,2) default 0,
  base_fgts_v numeric(14,2) default 0,
  fgts_v numeric(14,2) default 0,
  base_irrf_v numeric(14,2) default 0,

  -- Metadados
  observacoes text,
  criado_em timestamptz not null default now(),
  criado_por uuid references perfis(id),
  atualizado_em timestamptz,
  atualizado_por uuid references perfis(id),

  unique (funcionario_id, competencia, rescisao)
);

create index if not exists contracheques_competencia_idx on contracheques(competencia);
create index if not exists contracheques_funcionario_idx on contracheques(funcionario_id);

comment on table contracheques is
  'Contracheques recebidos da contabilidade (um por funcionário por competência; segundo registro quando é rescisão no mesmo mês). Dados conferidos contra o cadastro e o adiantamento quinzenal.';

alter table contracheques enable row level security;

-- Policy: todo mundo do DP (admin/rh/financeiro) pode ler/gravar
create policy contracheques_sel on contracheques for select to authenticated using (
  exists (select 1 from perfis p where p.id = auth.uid() and p.ativo and p.papel in ('admin','rh','financeiro'))
);
create policy contracheques_ins on contracheques for insert to authenticated with check (
  exists (select 1 from perfis p where p.id = auth.uid() and p.ativo and p.papel in ('admin','rh','financeiro'))
);
create policy contracheques_upd on contracheques for update to authenticated using (
  exists (select 1 from perfis p where p.id = auth.uid() and p.ativo and p.papel in ('admin','rh','financeiro'))
) with check (
  exists (select 1 from perfis p where p.id = auth.uid() and p.ativo and p.papel in ('admin','rh','financeiro'))
);
create policy contracheques_del on contracheques for delete to authenticated using (
  exists (select 1 from perfis p where p.id = auth.uid() and p.ativo and p.papel in ('admin','rh','financeiro'))
);

grant select, insert, update, delete on public.contracheques to authenticated;

-- View que junta contracheque + adto já pago em pagamentos de adiantamento
-- da mesma competência, e calcula o saldo real a pagar.
create or replace view v_contracheques as
with adtos as (
  select pi.funcionario_id,
         date_trunc('month', p.data_pagamento)::date as competencia,
         sum(pi.valor) filter (where not pi.removido) as adto_valor
    from pagamento_itens pi
    join pagamentos p on p.id = pi.pagamento_id
   where p.tipo = 'adiantamento' and p.status = 'pago'
   group by pi.funcionario_id, date_trunc('month', p.data_pagamento)::date
)
select c.*,
       f.nome as funcionario_nome,
       f.cpf,
       f.data_admissao as admissao_sistema,
       f.data_demissao,
       f.salario as salario_sistema,
       f.adicional_pct,
       f.empregador_id,
       coalesce(a.adto_valor, 0) as adto_pago_v,
       (c.liquido_v - coalesce(a.adto_valor, 0)) as saldo_a_pagar_v,
       case
         when c.admissao_contracheque is not null and f.data_admissao is not null
              and c.admissao_contracheque <> f.data_admissao
         then true else false
       end as divergencia_admissao
  from contracheques c
  join funcionarios f on f.id = c.funcionario_id
  left join adtos a on a.funcionario_id = c.funcionario_id
                   and a.competencia = c.competencia;

grant select on v_contracheques to authenticated;

notify pgrst, 'reload schema';
