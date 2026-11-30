-- Permitir segurar/devolver funcionário mesmo com o pagamento já FECHADO.
-- Quando o status é 'fechado', recalculamos as contas a pagar (lancamentos)
-- que o pagamento gerou, para refletir a saída/retorno do funcionário.

-- Helper: recalcula o valor das contas a pagar (lancamentos ligados ao pagamento).
-- Usa as mesmas agregações do pagamento_fechar: uma conta por empresa+obra, uma
-- conta consolidada de "Pagamentos diretos aos funcionários", uma de "Passagens
-- e alimentação". Lançamento que ficar zerado é cancelado.
create or replace function public._pg_recalc_lancamentos(p_pagamento uuid)
returns void language plpgsql security definer set search_path = 'public' as $$
declare r record; v numeric;
begin
  for r in
    select l.id, l.obra_id, l.favorecido
      from lancamentos l
     where l.pagamento_id = p_pagamento and l.status = 'aberto'
       and l.categoria = 'mao_de_obra' and l.descricao like '%(folha e taxa)'
  loop
    select coalesce(sum(i.valor), 0) into v
      from pagamento_itens i join empregadores em on em.id = i.empregador_id
     where i.pagamento_id = p_pagamento and not i.removido and i.destino = 'empresa'
       and em.nome = r.favorecido and i.obra_id is not distinct from r.obra_id;
    if v > 0 then
      update lancamentos set valor = v, atualizado_em = now() where id = r.id;
    else
      update lancamentos set status = 'cancelado',
        motivo_cancelamento = coalesce(motivo_cancelamento, 'Pagamento esvaziado por segurar funcionário(s)'),
        atualizado_em = now()
       where id = r.id;
    end if;
  end loop;

  select coalesce(sum(i.valor), 0) into v from pagamento_itens i
   where i.pagamento_id = p_pagamento and not i.removido and i.destino <> 'empresa'
     and i.categoria not in ('passagem','alimentacao');
  update lancamentos
     set valor = v,
         status = case when v > 0 then 'aberto' else 'cancelado' end,
         motivo_cancelamento = case when v > 0 then null else coalesce(motivo_cancelamento, 'Pagamento esvaziado por segurar funcionário(s)') end,
         atualizado_em = now()
   where pagamento_id = p_pagamento and status = 'aberto'
     and descricao = 'Pagamentos diretos aos funcionários';

  select coalesce(sum(i.valor), 0) into v from pagamento_itens i
   where i.pagamento_id = p_pagamento and not i.removido and i.destino <> 'empresa'
     and i.categoria in ('passagem','alimentacao');
  update lancamentos
     set valor = v,
         status = case when v > 0 then 'aberto' else 'cancelado' end,
         motivo_cancelamento = case when v > 0 then null else coalesce(motivo_cancelamento, 'Pagamento esvaziado por segurar funcionário(s)') end,
         atualizado_em = now()
   where pagamento_id = p_pagamento and status = 'aberto'
     and descricao = 'Passagens e alimentação';
end $$;

create or replace function public.pagamento_segurar(p_pagamento uuid, p_funcionario uuid)
returns uuid language plpgsql security definer set search_path = 'public' as $function$
declare pg pagamentos; sib uuid; movidas int; emps uuid[];
begin
  if not tem_papel('admin','rh','financeiro') then raise exception 'Apenas RH, financeiro ou diretoria mexem nos pagamentos'; end if;
  select * into pg from pagamentos where id = p_pagamento for update;
  if not found then raise exception 'Pagamento não encontrado'; end if;
  if pg.status not in ('rascunho', 'fechado') then raise exception 'Este pagamento já foi pago ou cancelado — não dá mais para segurar funcionário'; end if;
  if pg.separado_de is not null then raise exception 'Este já é o pagamento dos segurados'; end if;
  if p_funcionario is null then raise exception 'Informe o funcionário a segurar'; end if;

  select id into sib from pagamentos where separado_de = p_pagamento and status = 'rascunho' limit 1;
  if sib is null then
    insert into pagamentos (data_pagamento, titulo, tipo, periodo_inicio, periodo_fim, status, obra_id, separado_de, criado_por, observacoes)
    values (pg.data_pagamento, pg.titulo || ' — segurados (pagar depois)', pg.tipo, pg.periodo_inicio, pg.periodo_fim,
            'rascunho', pg.obra_id, p_pagamento, auth.uid(),
            'Funcionários segurados do pagamento "' || pg.titulo || '" para pagar depois.')
    returning id into sib;
  end if;

  select array_agg(distinct empregador_id) into emps
    from pagamento_itens
   where pagamento_id = p_pagamento and funcionario_id = p_funcionario and not removido and empregador_id is not null;

  update pagamento_itens set pagamento_id = sib
   where pagamento_id = p_pagamento and funcionario_id = p_funcionario and not removido;
  get diagnostics movidas = row_count;
  if movidas = 0 then raise exception 'Esse funcionário não tem linhas neste pagamento'; end if;

  if emps is not null then
    update pagamento_itens i set pagamento_id = sib
     where i.pagamento_id = p_pagamento and i.funcionario_id is null and i.destino = 'empresa' and not i.removido
       and i.empregador_id = any(emps)
       and not exists (select 1 from pagamento_itens j
                        where j.pagamento_id = p_pagamento and j.empregador_id = i.empregador_id
                          and j.funcionario_id is not null and not j.removido);
  end if;

  if pg.status = 'fechado' then
    perform _pg_recalc_lancamentos(p_pagamento);
  end if;

  return sib;
end $function$;

create or replace function public.pagamento_devolver(p_pagamento uuid, p_funcionario uuid)
returns uuid language plpgsql security definer set search_path = 'public' as $function$
declare pg pagamentos; alvo uuid; alvo_status text; emps uuid[];
begin
  if not tem_papel('admin','rh','financeiro') then raise exception 'Apenas RH, financeiro ou diretoria mexem nos pagamentos'; end if;
  select * into pg from pagamentos where id = p_pagamento for update;
  if not found then raise exception 'Pagamento não encontrado'; end if;
  if pg.status <> 'rascunho' then raise exception 'O pagamento dos segurados precisa estar em rascunho para devolver'; end if;
  if pg.separado_de is null then raise exception 'Este não é um pagamento de segurados'; end if;
  alvo := pg.separado_de;
  select status into alvo_status from pagamentos where id = alvo for update;
  if alvo_status not in ('rascunho','fechado') then raise exception 'O pagamento principal já foi pago ou cancelado — não dá mais para devolver'; end if;

  select array_agg(distinct empregador_id) into emps
    from pagamento_itens
   where pagamento_id = p_pagamento and funcionario_id = p_funcionario and not removido and empregador_id is not null;

  update pagamento_itens set pagamento_id = alvo
   where pagamento_id = p_pagamento and funcionario_id = p_funcionario and not removido;

  if emps is not null then
    update pagamento_itens i set pagamento_id = alvo
     where i.pagamento_id = p_pagamento and i.funcionario_id is null and i.destino = 'empresa' and not i.removido
       and i.empregador_id = any(emps)
       and not exists (select 1 from pagamento_itens j
                        where j.pagamento_id = p_pagamento and j.empregador_id = i.empregador_id
                          and j.funcionario_id is not null and not j.removido);
  end if;

  if not exists (select 1 from pagamento_itens where pagamento_id = p_pagamento and not removido) then
    update pagamentos set status = 'cancelado', motivo_cancelamento = 'Todos os segurados foram devolvidos ao pagamento principal' where id = p_pagamento;
  end if;

  if alvo_status = 'fechado' then
    perform _pg_recalc_lancamentos(alvo);
  end if;

  return alvo;
end $function$;
