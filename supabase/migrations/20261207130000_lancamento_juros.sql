-- Juros / multa por atraso em um lancamento
--
-- Quando o lancamento e pago em atraso, a diretoria registra o valor adicional
-- (juros, multa, encargo) sem precisar criar outro lancamento. O valor final
-- pago passa a ser valor + juros.
--
-- Nao apaga nem muda o valor original (contratado / combinado); so acrescenta.

alter table lancamentos
  add column if not exists juros numeric(14,2) not null default 0;

comment on column lancamentos.juros is
  'Juros, multa ou encargo por atraso. Somado ao valor original para dar o total a pagar.';

-- RPC para o front: altera so o campo juros, respeitando RLS.
create or replace function lancamento_salvar_juros(p_id uuid, p_juros numeric)
returns void
language plpgsql
security invoker
set search_path = public
as $$
begin
  if p_juros is null or p_juros < 0 then
    raise exception 'O valor de juros nao pode ser negativo';
  end if;

  update lancamentos
     set juros = p_juros,
         atualizado_em = now()
   where id = p_id
     and status = 'aberto';

  if not found then
    raise exception 'Nao foi possivel alterar os juros (lancamento nao existe, nao esta em aberto ou sem permissao).';
  end if;
end;
$$;

grant execute on function lancamento_salvar_juros(uuid, numeric) to authenticated;

notify pgrst, 'reload schema';
