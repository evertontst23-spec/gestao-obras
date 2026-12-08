-- ============================================================================
-- Fase 2.1: RPC de signup atomica
-- ============================================================================
-- Cria tenant + perfil (ou atualiza) + membro admin + assinatura em trial +
-- aceites LGPD em UMA transacao. Se qualquer passo falhar, nada fica.
--
-- Fluxo no app:
--   1. User chega em /signup, preenche form (empresa, nome, email, senha, plano)
--   2. Cliente chama supabase.auth.signUp -> cria auth.user
--   3. Cliente chama RPC admin.signup_criar_tenant com os dados
--   4. RPC cria tudo em cascata
--   5. Redireciona para /onboarding ou /
-- ============================================================================

create or replace function admin.signup_criar_tenant(
  p_nome_tenant text,
  p_slug_tenant text,
  p_nome_usuario text,
  p_plano_slug text,
  p_ciclo text default 'mensal',
  p_cnpj text default null,
  p_telefone text default null,
  p_ip inet default null,
  p_user_agent text default null,
  p_termos_versao text default '2026-12-01',
  p_privacidade_versao text default '2026-12-01'
) returns jsonb
  language plpgsql
  security definer
  set search_path to 'admin','public'
as $$
declare
  v_user uuid := auth.uid();
  v_email text;
  v_plano admin.planos;
  v_tenant admin.tenants;
  v_assinatura admin.assinaturas;
  v_trial_ate date := (now() + interval '14 days')::date;
begin
  if v_user is null then
    raise exception 'Usuario nao autenticado';
  end if;
  if length(trim(p_nome_tenant)) < 2 then
    raise exception 'Nome da empresa muito curto';
  end if;
  if length(trim(p_nome_usuario)) < 2 then
    raise exception 'Seu nome muito curto';
  end if;

  select * into v_plano from admin.planos where slug = p_plano_slug and ativo;
  if v_plano is null then
    raise exception 'Plano "%" nao disponivel', p_plano_slug;
  end if;

  select email into v_email from auth.users where id = v_user;

  insert into public.perfis (id, nome, email, telefone, papel, ativo)
  values (v_user, p_nome_usuario, v_email, p_telefone, 'admin', true)
  on conflict (id) do update
    set nome = excluded.nome, telefone = excluded.telefone, atualizado_em = now();

  insert into admin.tenants (nome, cnpj, slug, status, trial_ate)
  values (p_nome_tenant, p_cnpj, p_slug_tenant, 'em_trial', v_trial_ate)
  returning * into v_tenant;

  insert into admin.tenant_membros (tenant_id, usuario_id, papel, ativo, convidado_por)
  values (v_tenant.id, v_user, 'admin', true, v_user);

  insert into admin.assinaturas (
    tenant_id, plano_id, ciclo, status, valor_centavos, trial_ate, proxima_cobranca
  ) values (
    v_tenant.id, v_plano.id, p_ciclo, 'em_trial',
    case when p_ciclo = 'anual' then coalesce(v_plano.preco_anual_centavos, v_plano.preco_mensal_centavos * 12)
         else v_plano.preco_mensal_centavos end,
    v_trial_ate, v_trial_ate
  ) returning * into v_assinatura;

  insert into admin.aceites_termos (usuario_id, tenant_id, documento, versao, ip, user_agent)
  values
    (v_user, v_tenant.id, 'termos_uso',  p_termos_versao,      p_ip, p_user_agent),
    (v_user, v_tenant.id, 'privacidade', p_privacidade_versao, p_ip, p_user_agent)
  on conflict do nothing;

  return jsonb_build_object(
    'tenant_id', v_tenant.id,
    'tenant_slug', v_tenant.slug,
    'assinatura_id', v_assinatura.id,
    'trial_ate', v_trial_ate,
    'plano', v_plano.slug
  );
end $$;

grant execute on function admin.signup_criar_tenant(
  text, text, text, text, text, text, text, inet, text, text, text
) to authenticated;
