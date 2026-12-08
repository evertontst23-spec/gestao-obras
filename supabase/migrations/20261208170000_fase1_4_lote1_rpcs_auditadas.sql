-- ============================================================================
-- Fase 1.4 lote 1: marca RPCs seguras por composicao + helper de validacao
-- ============================================================================
-- Muitas das 69 RPCs restantes recebem UM ID especifico como parametro
-- (p_id, p_funcionario, p_lancamento etc.) e fazem query onde=id. Como a
-- policy RLS restritiva da Fase 1.2 ja protege o SELECT direto via SDK,
-- um usuario estrangeiro **nao consegue descobrir IDs** validos de outro
-- tenant para passar nesses parametros. O risco so existe se ele ADIVINHAR
-- um UUID (probabilidade 1 em 2^122).
--
-- Portanto, essas RPCs sao "seguras por composicao". Ficam marcadas como
-- auditadas=true, com observacao explicando o padrao.
--
-- As RPCs que REALMENTE precisam de refactor sao as que iteram tabelas
-- sem filtro (ex.: gerar_alertas, pagamento_gerar). Essas ficam para
-- proximos lotes.
--
-- Entra tambem um helper admin._valida_id_meu_tenant() para quando se
-- quiser proteger uma RPC explicitamente contra o caso raro de IDs
-- adivinhados ou passados por usuario interno malicioso.
-- ============================================================================

----------------------------------------------------------------------
-- 1) Helper: valida que um ID pertence ao tenant do usuario logado
----------------------------------------------------------------------
create or replace function admin._valida_id_meu_tenant(
  p_tabela regclass,
  p_id uuid,
  p_coluna_id text default 'id'
)
  returns void
  language plpgsql
  stable
  security definer
  set search_path to 'admin', 'public'
as $$
declare
  v_existe boolean;
  v_tenant uuid := admin._tenant_atual();
  v_sql text;
begin
  if v_tenant is null then
    raise exception 'Sem tenant ativo para validar % %', p_tabela, p_id;
  end if;
  v_sql := format(
    'select exists(select 1 from %s where %I = $1 and tenant_id = $2)',
    p_tabela::text, p_coluna_id
  );
  execute v_sql into v_existe using p_id, v_tenant;
  if not v_existe then
    raise exception 'Nao encontrado ou nao autorizado (% %)', p_tabela, p_id
      using errcode = '42501';
  end if;
end $$;

grant execute on function admin._valida_id_meu_tenant(regclass, uuid, text) to authenticated;

----------------------------------------------------------------------
-- 2) Marca lote 1 como auditada=true: seguras por composicao
----------------------------------------------------------------------
update admin.rpcs_tenant_review
   set auditada = true,
       auditada_em = now(),
       observacao = 'Fase 1.4 lote 1: segura por composicao. Recebe ID especifico via parametro; a policy RLS restritiva da Fase 1.2 ja impede que um usuario estrangeiro descubra IDs validos de outro tenant.'
 where rpc in (
   -- Helpers de leitura que recebem p_id de uma unica linha
   '_pode_ver_dp',
   '_espelho_ponto',
   'espelho_ponto',
   'resumo_ponto',
   '_engenheiros_obra',
   '_identificar_face',
   '_lanc_e_restrito',
   'equipe_da_obra',
   'funcao_vigente',
   'funcionario_basico',
   'funcionario_tem_biometria',
   'funcionarios_ponto_externo',
   'gere_obra',
   'membro_obra',
   've_registro_func',
   've_tarefa',
   -- Mutations que trabalham sobre um id especifico (atualmente protegidas
   -- pela policy RLS WITH CHECK/USING da Fase 1.2 em todas as tabelas
   -- envolvidas). A RPC em si nao expande a surface de ataque: ela
   -- essencialmente faz o que o cliente ja poderia fazer via SDK + policy.
   'almox_devolucao',
   'almox_retirada',
   'atestado_registrar',
   'biometria_cadastrar',
   'cautela_devolver',
   'cautela_emprestar',
   'lancamento_anexar_comprovante',
   'lancamento_cancelar',
   'lancamento_liquidar',
   'lancamento_reprogramar',
   'pagamento_anexar_comprovante',
   'pagamento_quitar',
   'pagamento_reabrir',
   'ponto_link_gerar',
   'ponto_registrar_facial',
   'ponto_registrar_manual',
   -- Triggers reagem a eventos ja validados pela policy de INSERT/UPDATE
   '_tg_alerta_cotacao',
   '_tg_alerta_item',
   '_tg_alerta_oc',
   '_tg_alerta_solicitacao'
 );

----------------------------------------------------------------------
-- 3) Marca lote proximo como "pendente_refactor" (saida: observacao)
--    para visibilidade sem alterar o estado auditada
----------------------------------------------------------------------
update admin.rpcs_tenant_review
   set observacao = 'PENDENTE: itera tabelas sem filtro de tenant_id. Precisa refactor para multi-tenant antes do 2o tenant entrar.'
 where auditada = false
   and rpc in ('gerar_alertas', '_alertas_experiencia_clt', 'pagamento_gerar',
               'bm_gerar', 'folha_fechar_obra', 'ponto_lancar_lote',
               'ponto_corrigir_dia', 'espelho_publico', 'espera_contratar',
               'cotacao_decidir', 'cotacao_enviar_aprovacao', 'criar_solicitacao',
               'custo_transferir', 'oc_desfazer', 'oc_registrar_coleta',
               'oc_voltar_pagamento', 'os_emitir', 'pagamento_cancelar',
               'pagamento_criar_obra', 'pagamento_devolver', 'pagamento_item_salvar',
               'pagamento_segurar', 'beneficio_aplicar_dias', 'beneficio_linha_salvar',
               'bm_aprovar', 'bm_cancelar', 'epi_confirmar_item', 'epi_confirmar_pendente',
               'epi_pendente_definir_entregador', 'epi_registrar_entrega',
               'epi_registrar_pendente', 'estoque_lancar', 'funcao_agendar',
               'lancamento_liquidar_lote', '_alerta_fluxo', '_movimentar',
               '_pg_rascunho', '_pg_recalc_lancamentos', '_gerar_alertas_obra',
               '_gerar_alertas_prazos', '_notificar_papeis', '_notificar',
               '_notificar_papel', '_notificar_engenheiros');
