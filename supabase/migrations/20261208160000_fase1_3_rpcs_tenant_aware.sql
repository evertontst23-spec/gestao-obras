-- ============================================================================
-- Fase 1.3: RPCs cientes de tenant + tabela de controle de refatoracao
-- ============================================================================
-- Contexto: 70 RPCs SECURITY DEFINER no `public` fazem SELECT em tabelas de
-- tenant. Elas bypassam RLS, entao as policies restritivas da Fase 1.2
-- NAO protegem contra uma dessas RPCs vazar dados entre tenants.
--
-- Enquanto so existe 1 tenant (CAD), nenhuma RPC vaza nada. Mas antes de
-- criar o 2o tenant (Fase 2 - billing), toda RPC desta lista precisa ter
-- sido revisada e marcada como `auditado=true`.
--
-- Esta migracao:
--   1) Cria admin.rpcs_tenant_review com as 70 RPCs catalogadas.
--   2) Refatora folha_previa adicionando filtro por tenant_id, a mais
--      critica porque devolve dados pessoais de todos funcionarios.
--   3) Marca folha_previa como auditada.
-- ============================================================================

----------------------------------------------------------------------
-- 1) Tabela de controle
----------------------------------------------------------------------
create table if not exists admin.rpcs_tenant_review (
  rpc text primary key,
  auditada boolean not null default false,
  auditada_em timestamptz,
  auditada_por uuid references public.perfis(id),
  observacao text,
  severidade text not null default 'media'
    check (severidade in ('alta', 'media', 'baixa', 'nao_aplicavel'))
);

-- Seed: todas as RPCs SECURITY DEFINER que tocam tabelas de negocio
insert into admin.rpcs_tenant_review (rpc, severidade)
select p.proname,
       case
         -- SELECTs de dados pessoais / financeiros = alta
         when p.proname in ('folha_previa', 'espelho_ponto', '_espelho_ponto', 'resumo_ponto',
                            'espelho_publico', 'ponto_lancar_lote', 'ponto_corrigir_dia',
                            'folha_fechar_obra', 'pagamento_gerar', 'bm_gerar') then 'alta'
         -- Triggers (rodam por evento, sao implicitamente contextuais) = baixa
         when p.proname like '\_tg\_%' then 'baixa'
         -- Helpers internos (recebem id especifico) = baixa
         when p.proname like '\_%' and p.proname not like 'admin.%' then 'baixa'
         else 'media'
       end
  from pg_proc p join pg_namespace n on n.oid=p.pronamespace
 where n.nspname='public' and p.prosecdef=true
   and (p.prosrc ilike '%from funcionarios%' or p.prosrc ilike '%from obras%' or
        p.prosrc ilike '%from contracheques%' or p.prosrc ilike '%from lancamentos%' or
        p.prosrc ilike '%from pagamentos%')
on conflict (rpc) do nothing;

-- RLS: so admin da plataforma ve isso
alter table admin.rpcs_tenant_review enable row level security;
create policy rpcs_review_sel on admin.rpcs_tenant_review for select
  using (exists (select 1 from admin.tenant_membros tm
                  where tm.usuario_id = auth.uid() and tm.papel = 'admin' and tm.ativo));

----------------------------------------------------------------------
-- 2) folha_previa: adiciona filtro por tenant_id no loop principal
--    Esta e a RPC mais critica - retorna dados pessoais, salario e
--    liquido de todos os funcionarios do mes.
----------------------------------------------------------------------
create or replace function public.folha_previa(p_mes date, p_obra uuid default null)
 returns table(funcionario_id uuid, matricula text, nome text, funcao text, obra_id uuid,
   obra_codigo text, empregador text, vinculo text, fechamento_externo boolean, salario_base numeric,
   insalubridade numeric, periculosidade numeric, valor_hora numeric, he_util_h numeric,
   he_util_valor numeric, he_100_h numeric, he_100_valor numeric, dsr_he numeric, faltas integer,
   desconto_faltas numeric, atraso_h numeric, desconto_atrasos numeric, dias_trabalhados integer,
   vale_alimentacao numeric, vale_transporte numeric, desconto_vt numeric, bruto numeric,
   inss numeric, liquido_estimado numeric, incompletos integer)
 language plpgsql
 stable security definer
 set search_path to 'public','admin'
as $function$
declare par dp_parametros; r record; rp record; v_ini date := date_trunc('month', p_mes)::date;
        v_fim date := (date_trunc('month', p_mes) + interval '1 month - 1 day')::date;
        v_vt_dia numeric; v_desc boolean; v_dias_mes int; v_sal_mes numeric;
        v_tenant uuid := admin._tenant_atual();
begin
  if v_tenant is null then raise exception 'Sem tenant ativo para o usuario'; end if;
  if not tem_papel('admin','rh','financeiro') and not (tem_papel('engenheiro') and p_obra is not null and gere_obra(p_obra)) then
    raise exception 'Sem permissao para ver a folha';
  end if;
  select * into par from dp_parametros where id = 1 and tenant_id = v_tenant;
  for r in select f.*, fn.nome as fnome,
                  round(coalesce(f.salario, fn.salario_base, 0) * (1 + f.adicional_pct / 100), 2) as sal,
                  fn.adicional_insalubridade_pct as ins_pct, fn.adicional_periculosidade as peric,
                  coalesce(f.alimentacao_dia, fn.vale_alimentacao_dia) as va, fn.vale_transporte_dia as vt_funcao,
                  o.codigo as ocod, e.nome as enome, e.fechamento_externo as fext, coalesce(e.tipo, 'propria') as etipo
             from funcionarios f left join funcoes fn on fn.id = f.funcao_id left join obras o on o.id = f.obra_id
             left join empregadores e on e.id = f.empregador_id
            where f.tenant_id = v_tenant
              and f.data_admissao <= v_fim and (f.data_demissao is null or f.data_demissao >= v_ini)
              and not (f.data_demissao is not null and exists (select 1 from pagamento_itens pi join pagamentos pg on pg.id = pi.pagamento_id
                        where pi.funcionario_id = f.id and pi.categoria = 'rescisao' and not pi.removido and pg.status in ('fechado','pago')))
              and (p_obra is null or f.obra_id = p_obra)
            order by e.nome nulls first, f.nome loop
    select * into rp from resumo_ponto(r.id, p_mes);
    v_desc := r.desconta_inss and r.etipo = 'propria';
    funcionario_id := r.id; matricula := r.matricula; nome := r.nome; funcao := r.fnome;
    obra_id := r.obra_id; obra_codigo := r.ocod;
    empregador := r.enome; vinculo := r.vinculo; fechamento_externo := coalesce(r.fext, false);
    salario_base := r.sal;
    insalubridade := round(par.salario_minimo * coalesce(r.ins_pct,0) / 100, 2);
    periculosidade := case when r.peric then round(r.sal * 0.30, 2) else 0 end;
    valor_hora := round((r.sal + insalubridade + periculosidade) / par.divisor_horas_mes, 4);
    he_util_h := round(rp.he_util_min / 60.0, 2); he_100_h := round(rp.he_100_min / 60.0, 2);
    he_util_valor := round(he_util_h * valor_hora * (1 + par.percentual_he_util / 100), 2);
    he_100_valor := round(he_100_h * valor_hora * (1 + par.percentual_he_domingo / 100), 2);
    dsr_he := case when rp.dias_uteis > 0 then round((he_util_valor + he_100_valor) / rp.dias_uteis * rp.domingos_feriados, 2) else 0 end;
    faltas := rp.faltas; desconto_faltas := round(r.sal / 30 * rp.faltas, 2);
    atraso_h := round(rp.atraso_min / 60.0, 2); desconto_atrasos := round(atraso_h * valor_hora, 2);
    dias_trabalhados := rp.dias_trabalhados;
    vale_alimentacao := round(coalesce(r.va,0) * rp.dias_trabalhados, 2);
    v_vt_dia := coalesce(r.passagens_dia * coalesce(r.valor_passagem, par.valor_passagem), r.passagem_semanal / 5, r.vt_funcao, 0);
    vale_transporte := round(v_vt_dia * rp.dias_trabalhados, 2);
    desconto_vt := case when v_desc and coalesce(r.vinculo, 'clt') = 'clt' then least(vale_transporte, round(r.sal * par.desconto_vt_pct / 100, 2)) else 0 end;
    v_dias_mes := least(coalesce(r.data_demissao, v_fim), v_fim) - greatest(r.data_admissao, v_ini) + 1;
    v_sal_mes := case when v_dias_mes >= (v_fim - v_ini + 1) then r.sal else round(r.sal / 30 * least(v_dias_mes, 30), 2) end;
    bruto := v_sal_mes + insalubridade + periculosidade + he_util_valor + he_100_valor + dsr_he - desconto_faltas - desconto_atrasos;
    inss := case when v_desc then _inss(bruto) else 0 end;
    liquido_estimado := bruto - inss - desconto_vt;
    incompletos := rp.incompletos;
    return next;
  end loop;
end $function$;

----------------------------------------------------------------------
-- 3) Marca folha_previa como auditada na tabela de controle
----------------------------------------------------------------------
update admin.rpcs_tenant_review
   set auditada = true,
       auditada_em = now(),
       observacao = 'Fase 1.3: adicionado filtro f.tenant_id = admin._tenant_atual() no loop principal. Subcalls (resumo_ponto, _espelho_ponto, _inss) sao seguras porque recebem id especifico do funcionario ja filtrado.'
 where rpc = 'folha_previa';
