-- Apagar de vez cotação / OC que nunca viraram compra real.
-- Mantém a trava global de exclusão, mas libera caminho via flag de sessão
-- usada por RPCs SECURITY DEFINER controladas.

-- 1) trava global: só deleta quando app.permitir_exclusao = 'on'
create or replace function public._tg_bloquear_exclusao()
returns trigger
language plpgsql
set search_path to 'public'
as $$
begin
  if coalesce(current_setting('app.permitir_exclusao', true), '') = 'on' then
    return old;
  end if;
  raise exception 'Exclusão não permitida em "%": o histórico operacional é permanente. Use cancelamento.',
    tg_table_name using errcode = 'P0001';
end $$;

-- 2) apagar OC de vez (nunca comprada): status emitida/pronta/cancelada,
--    zero recebimento, zero lançamento liquidado
create or replace function public.oc_apagar_de_vez(p_oc uuid, p_motivo text)
returns void
language plpgsql
security definer
set search_path to 'public'
as $$
declare o ordens_compra;
begin
  if not tem_papel('admin') then raise exception 'Apenas a diretoria apaga ordem de compra de vez'; end if;
  if coalesce(length(trim(p_motivo)),0) < 5 then raise exception 'Informe o motivo (mínimo 5 letras)'; end if;

  select * into o from ordens_compra where id = p_oc for update;
  if not found then raise exception 'OC não encontrada'; end if;

  if o.status not in ('emitida','pronta_coleta','cancelada') then
    raise exception 'OC já teve movimento (%). Só é possível apagar de vez OC que nunca foi recebida.', o.status;
  end if;
  if exists (select 1 from oc_itens where oc_id = p_oc and coalesce(quantidade_recebida,0) > 0) then
    raise exception 'OC já teve recebimento parcial — não pode ser apagada';
  end if;
  if exists (select 1 from lancamentos where oc_id = p_oc and status = 'liquidado') then
    raise exception 'Financeiro já pagou essa OC — desfaça o pagamento primeiro';
  end if;

  perform set_config('app.permitir_exclusao', 'on', true);

  -- solta itens de solicitação que apontavam pra OC
  update solicitacao_itens set oc_id = null, status = 'em_cotacao'
    where oc_id = p_oc and status in ('compra_autorizada','comprado');

  delete from lancamentos   where oc_id = p_oc;  -- só sobrou cancelado/aberto
  delete from oc_documentos where oc_id = p_oc;
  delete from oc_eventos    where oc_id = p_oc;
  delete from oc_itens      where oc_id = p_oc;
  delete from ordens_compra where id    = p_oc;

  perform set_config('app.permitir_exclusao', '', true);
end $$;

grant execute on function public.oc_apagar_de_vez(uuid, text) to authenticated;

-- 3) apagar cotação de vez (nunca virou compra real)
create or replace function public.cotacao_apagar_de_vez(p_cotacao uuid, p_motivo text)
returns void
language plpgsql
security definer
set search_path to 'public'
as $$
declare c cotacoes;
begin
  if not tem_papel('admin') then raise exception 'Apenas a diretoria apaga cotação de vez'; end if;
  if coalesce(length(trim(p_motivo)),0) < 5 then raise exception 'Informe o motivo (mínimo 5 letras)'; end if;

  select * into c from cotacoes where id = p_cotacao for update;
  if not found then raise exception 'Cotação não encontrada'; end if;

  -- OCs ligadas precisam estar todas em estado apagável
  if exists (
    select 1 from ordens_compra o
    where o.cotacao_id = p_cotacao
      and ( o.status not in ('emitida','pronta_coleta','cancelada')
            or exists (select 1 from oc_itens i where i.oc_id = o.id and coalesce(i.quantidade_recebida,0) > 0)
            or exists (select 1 from lancamentos l where l.oc_id = o.id and l.status = 'liquidado') )
  ) then
    raise exception 'A cotação gerou OC com recebimento ou pagamento liquidado — não pode ser apagada';
  end if;

  perform set_config('app.permitir_exclusao', 'on', true);

  -- solta itens de solicitação
  update solicitacao_itens set cotacao_id = null where cotacao_id = p_cotacao;
  update solicitacao_itens set oc_id = null, status = 'em_cotacao'
    where oc_id in (select id from ordens_compra where cotacao_id = p_cotacao)
      and status in ('compra_autorizada','comprado');

  -- destrava proposta_escolhida_id (FK pra propostas que vão sumir)
  update cotacoes set proposta_escolhida_id = null where id = p_cotacao;

  -- OCs filhas + seus dependentes
  delete from lancamentos   where oc_id in (select id from ordens_compra where cotacao_id = p_cotacao);
  delete from oc_documentos where oc_id in (select id from ordens_compra where cotacao_id = p_cotacao);
  delete from oc_eventos    where oc_id in (select id from ordens_compra where cotacao_id = p_cotacao);
  delete from oc_itens      where oc_id in (select id from ordens_compra where cotacao_id = p_cotacao);
  delete from ordens_compra where cotacao_id = p_cotacao;

  -- propostas e preços
  delete from cotacao_precos    where proposta_id in (select id from cotacao_propostas where cotacao_id = p_cotacao);
  delete from cotacao_propostas where cotacao_id = p_cotacao;

  -- cotação + colaterais
  delete from cotacao_itens        where cotacao_id = p_cotacao;
  delete from cotacao_envios       where cotacao_id = p_cotacao;
  delete from cotacoes_excluidas   where cotacao_id = p_cotacao;
  delete from cotacoes             where id         = p_cotacao;

  perform set_config('app.permitir_exclusao', '', true);
end $$;

grant execute on function public.cotacao_apagar_de_vez(uuid, text) to authenticated;
