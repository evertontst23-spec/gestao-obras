-- Web Push: assinaturas de notificação do navegador/PWA
--
-- Cada vez que um usuário aceita receber notificações no celular, o navegador
-- gera uma assinatura (endpoint + chaves). Guardamos aqui. Quando uma
-- notificacao nova entra, a Edge Function 'enviar-push' dispara um push vazio
-- para cada endpoint, e o service worker busca as notificacoes pendentes.

create table if not exists push_subscriptions (
  id uuid primary key default gen_random_uuid(),
  usuario_id uuid not null references perfis(id) on delete cascade,
  endpoint text not null unique,
  p256dh text not null,
  auth text not null,
  user_agent text,
  criado_em timestamptz not null default now(),
  ultimo_uso timestamptz
);
create index if not exists push_subscriptions_usuario_idx on push_subscriptions (usuario_id);

alter table push_subscriptions enable row level security;

drop policy if exists push_sub_sel on push_subscriptions;
create policy push_sub_sel on push_subscriptions for select
  using (usuario_id = auth.uid());

drop policy if exists push_sub_ins on push_subscriptions;
create policy push_sub_ins on push_subscriptions for insert
  with check (usuario_id = auth.uid());

drop policy if exists push_sub_del on push_subscriptions;
create policy push_sub_del on push_subscriptions for delete
  using (usuario_id = auth.uid());

-- RPC para o cliente registrar sua assinatura (upsert por endpoint).
create or replace function push_registrar(p_endpoint text, p_p256dh text, p_auth text, p_user_agent text default null)
returns uuid
language plpgsql
security invoker
set search_path = public
as $$
declare v_id uuid;
begin
  if auth.uid() is null then
    raise exception 'Precisa estar logado para registrar notificações push.';
  end if;
  insert into push_subscriptions (usuario_id, endpoint, p256dh, auth, user_agent)
    values (auth.uid(), p_endpoint, p_p256dh, p_auth, p_user_agent)
    on conflict (endpoint) do update
      set usuario_id = excluded.usuario_id,
          p256dh = excluded.p256dh,
          auth = excluded.auth,
          user_agent = excluded.user_agent,
          ultimo_uso = now()
    returning id into v_id;
  return v_id;
end;
$$;

grant execute on function push_registrar(text, text, text, text) to authenticated;

-- RPC para o cliente desregistrar (quando desativa no botão)
create or replace function push_desregistrar(p_endpoint text)
returns void
language plpgsql
security invoker
set search_path = public
as $$
begin
  delete from push_subscriptions where endpoint = p_endpoint and usuario_id = auth.uid();
end;
$$;

grant execute on function push_desregistrar(text) to authenticated;

-- Trigger após insert em notificacoes: chama a Edge Function 'enviar-push'
-- via pg_net. A Edge Function tem acesso ao banco com service_role e cuida
-- da criptografia VAPID. Payload para a função: { notificacao_id }.

create extension if not exists pg_net with schema extensions;

create or replace function _disparar_push_para_notificacao()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare v_base text; v_anon text;
begin
  -- Variáveis do projeto: setadas uma vez pelo administrador.
  -- select current_setting('app.supabase_url', true) e app.service_role_key, true
  -- Para não repetir essas constantes a cada deploy, deixamos o URL da Edge
  -- Function diretamente aqui — a chave VAPID fica só na Edge Function, e a
  -- Edge Function usa o SERVICE_ROLE que está no ambiente dela.
  v_base := current_setting('app.push_url', true);
  if v_base is null or v_base = '' then
    -- Função não configurada ainda: ignora silenciosamente (notificação segue
    -- aparecendo no sino, só não dispara push).
    return NEW;
  end if;
  v_anon := current_setting('app.push_anon', true);

  perform net.http_post(
    url := v_base,
    body := jsonb_build_object('notificacao_id', NEW.id),
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'Authorization', 'Bearer ' || coalesce(v_anon, ''))
  );
  return NEW;
exception when others then
  -- Nunca derruba o insert por causa de falha de push
  return NEW;
end;
$$;

drop trigger if exists notificacoes_push on notificacoes;
create trigger notificacoes_push
  after insert on notificacoes
  for each row execute function _disparar_push_para_notificacao();

notify pgrst, 'reload schema';
