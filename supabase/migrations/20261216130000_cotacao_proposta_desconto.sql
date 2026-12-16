-- =====================================================================
-- Cotação de fornecedor: campo desconto
-- --------------------------------------------------------------------
-- Algumas notas/propostas vêm com desconto concedido pelo fornecedor.
-- Agora dá para lançá-lo junto com o frete; entra no cálculo do
-- valor_total como: sum(preço × quantidade) + frete − desconto.
-- =====================================================================

alter table public.cotacao_propostas
  add column if not exists desconto numeric(14,2) not null default 0
  check (desconto >= 0);

comment on column public.cotacao_propostas.desconto is
  'Desconto concedido pelo fornecedor (R$). Subtraído do valor_total.';

create or replace function public.cotacao_proposta_salvar(
  p_cotacao uuid, p_fornecedor uuid, p_prazo integer, p_condicao text,
  p_frete numeric, p_precos jsonb, p_obs text default null, p_anexo text default null,
  p_desconto numeric default 0)
returns uuid
language plpgsql security definer set search_path = 'public'
as $$
declare c cotacoes; v_id uuid; it jsonb; v_total numeric;
begin
  if not tem_papel('compras','admin') then raise exception 'Apenas o comprador registra propostas'; end if;
  select * into c from cotacoes where id = p_cotacao for update;
  if not found or c.status <> 'em_cotacao' then raise exception 'A cotação não está aberta para propostas'; end if;
  insert into cotacao_propostas (cotacao_id, fornecedor_id, prazo_entrega_dias, condicao_pagamento, frete, desconto, observacoes, anexo_caminho, criado_por)
  values (p_cotacao, p_fornecedor, coalesce(p_prazo,0), p_condicao, coalesce(p_frete,0), coalesce(p_desconto,0), p_obs, p_anexo, auth.uid())
  on conflict (cotacao_id, fornecedor_id) do update set
     prazo_entrega_dias = excluded.prazo_entrega_dias,
     condicao_pagamento = excluded.condicao_pagamento,
     frete = excluded.frete, desconto = excluded.desconto,
     observacoes = excluded.observacoes,
     anexo_caminho = coalesce(excluded.anexo_caminho, cotacao_propostas.anexo_caminho)
  returning id into v_id;
  delete from cotacao_precos where proposta_id = v_id;
  for it in select * from jsonb_array_elements(p_precos) loop
    if not exists (select 1 from cotacao_itens where id = (it->>'cotacao_item_id')::uuid and cotacao_id = p_cotacao) then
      raise exception 'Item não pertence à cotação';
    end if;
    continue when exists (select 1 from cotacao_itens where id = (it->>'cotacao_item_id')::uuid and removido_em is not null);
    if nullif(it->>'preco_unitario','') is not null then
      insert into cotacao_precos values (v_id, (it->>'cotacao_item_id')::uuid, (it->>'preco_unitario')::numeric);
    end if;
  end loop;
  if (select count(*) from cotacao_precos where proposta_id = v_id)
     < (select count(*) from cotacao_itens where cotacao_id = p_cotacao and removido_em is null) then
    raise exception 'Informe o preço de todos os itens da cotação';
  end if;
  select round(sum(p.preco_unitario * i.quantidade), 2) + coalesce(p_frete,0) - coalesce(p_desconto,0) into v_total
    from cotacao_precos p join cotacao_itens i on i.id = p.cotacao_item_id where p.proposta_id = v_id;
  if v_total < 0 then raise exception 'Desconto maior que o valor total (R$ %, frete R$ %, desconto R$ %)', v_total, p_frete, p_desconto; end if;
  update cotacao_propostas set valor_total = v_total where id = v_id;
  return v_id;
end $$;
