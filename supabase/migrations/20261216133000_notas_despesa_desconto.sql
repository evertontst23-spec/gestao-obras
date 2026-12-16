-- =====================================================================
-- Notas e despesas avulsas: campo desconto no lançamento manual
-- --------------------------------------------------------------------
-- No form de /financeiro/notas, o usuário digita o subtotal e o
-- desconto; o front calcula o total (subtotal − desconto) e manda no
-- campo "valor". O desconto fica gravado junto só para registro.
-- =====================================================================

alter table public.notas_despesa
  add column if not exists desconto numeric(14,2) not null default 0
  check (desconto >= 0);

comment on column public.notas_despesa.desconto is
  'Desconto concedido (R$), para registro. "valor" já é o total final (com desconto aplicado).';

create or replace function public.nota_registrar(p jsonb)
returns uuid
language plpgsql security definer set search_path = 'public'
as $$
declare c categorias_nota; v_id uuid; v_lanc uuid; v_valor numeric; v_desconto numeric; v_data date; v_pago boolean; v_venc date; v_desc text; v_estab text;
begin
  perform _nota_permissao();
  select * into c from categorias_nota where id = nullif(p->>'categoria_id','')::int and ativo;
  if not found then raise exception 'Escolha a categoria da nota'; end if;
  v_valor := nullif(p->>'valor','')::numeric;
  if coalesce(v_valor, 0) <= 0 then raise exception 'Informe o valor da nota'; end if;
  v_desconto := coalesce(nullif(p->>'desconto','')::numeric, 0);
  if v_desconto < 0 then raise exception 'Desconto não pode ser negativo'; end if;
  v_data := coalesce(nullif(p->>'data_nota','')::date, hoje());
  if v_data > hoje() then raise exception 'A data da nota não pode ser futura'; end if;
  v_estab := trim(coalesce(p->>'estabelecimento',''));
  if length(v_estab) < 2 then raise exception 'Informe o estabelecimento / fornecedor'; end if;
  v_pago := coalesce((p->>'pago')::boolean, false);
  v_venc := case when v_pago then v_data else nullif(p->>'vencimento','')::date end;
  if v_venc is null then raise exception 'Informe o vencimento (ou marque que já foi paga)'; end if;
  v_desc := left(c.nome || ' — ' || v_estab || coalesce(' — ' || nullif(trim(p->>'descricao'),''), ''), 300);

  insert into lancamentos (obra_id, tipo, categoria, descricao, favorecido, valor, competencia, vencimento, documento_numero, caminho, origem, criado_por)
  values (nullif(p->>'obra_id','')::uuid, 'despesa', c.categoria_fin, v_desc, v_estab, v_valor, v_data, v_venc,
          nullif(trim(p->>'documento_numero'),''), nullif(p->>'caminho',''), 'nota', auth.uid())
  returning id into v_lanc;
  if v_pago then
    update lancamentos set status = 'liquidado', liquidado_em = v_data, valor_liquidado = v_valor,
           forma_pagamento = nullif(p->>'forma_pagamento',''), atualizado_em = now() where id = v_lanc;
  end if;

  insert into notas_despesa (categoria_id, obra_id, data_nota, estabelecimento, documento_numero, descricao, valor, desconto, pago, forma_pagamento,
                             vencimento, caminho, lancamento_id)
  values (c.id, nullif(p->>'obra_id','')::uuid, v_data, v_estab, nullif(trim(p->>'documento_numero'),''), nullif(trim(p->>'descricao'),''),
          v_valor, v_desconto, v_pago, case when v_pago then nullif(p->>'forma_pagamento','') end, v_venc, nullif(p->>'caminho',''), v_lanc)
  returning id into v_id;
  return v_id;
end $$;

-- v_notas_despesa com o novo campo
drop view if exists public.v_notas_despesa;

create view public.v_notas_despesa
with (security_invoker = true)
as
select n.id, n.numero, n.categoria_id, n.obra_id, n.data_nota, n.estabelecimento,
       n.documento_numero, n.descricao, n.valor, n.desconto, n.pago, n.forma_pagamento,
       n.vencimento, n.caminho, n.lancamento_id, n.status, n.motivo_cancelamento,
       n.criado_por, n.criado_em,
       c.nome as categoria_nome, c.categoria_fin,
       o.codigo as obra_codigo, o.nome as obra_nome,
       p.nome as criado_por_nome,
       l.status as lancamento_status, l.numero as lancamento_numero
  from notas_despesa n
  join categorias_nota c on c.id = n.categoria_id
  left join obras o on o.id = n.obra_id
  left join perfis p on p.id = n.criado_por
  left join lancamentos l on l.id = n.lancamento_id;

grant select on public.v_notas_despesa to authenticated;
