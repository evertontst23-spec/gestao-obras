-- Adiciona o campo adiantamento_v em contracheques — o adto quinzenal (código 981
-- DESC.ADIANT.SALARIAL) que a contabilidade pode lançar como desconto dentro do
-- próprio contracheque.
--
-- Quando a contabilidade lança o adto dentro do contracheque:
--   liquido_v = total_vencimentos_v - inss_v - adiantamento_v
--   Esse líquido já é o saldo real a pagar no fechamento (05/12).
--
-- Quando o contracheque não traz o adto:
--   liquido_v = total_vencimentos_v - inss_v
--   saldo_a_pagar_v (via view) = liquido_v - adto_pago_v (vindo da tabela pagamentos)

drop view if exists v_contracheques;
alter table contracheques add column if not exists adiantamento_v numeric(14,2) default 0;

create view v_contracheques as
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
       case
         when coalesce(c.adiantamento_v, 0) > 0 then c.liquido_v
         else c.liquido_v - coalesce(a.adto_valor, 0)
       end as saldo_a_pagar_v,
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
