-- Fim da escala 6x1: nova jornada de 42h semanais em escala 5x2.
-- Seg a sex 07:00–12:00 / 13:00–16:24 (8h24 = 504 min por dia), sábado e domingo de folga. Divisor do valor-hora: 42 × 5 = 210h.
-- Vale a partir de dp_parametros.jornada_42h_desde — antes dessa data o ponto e a folha seguem a regra antiga (44h, divisor 220).
alter table dp_parametros add column if not exists jornada_42h_desde date;
alter table dp_parametros add column if not exists divisor_horas_mes_42h integer not null default 210;
comment on column dp_parametros.jornada_42h_desde is 'Início da jornada 42h (5x2, 8h24 seg-sex). Antes: 44h com compensação do sábado.';

update dp_parametros set jornada_42h_desde = '2026-12-16' where id = 1 and jornada_42h_desde is null;

-- Ponto: jornada prevista do dia
do $$
declare def text; novo text;
begin
  def := pg_get_functiondef('public._espelho_ponto(uuid,date,date)'::regprocedure);
  if position('jornada_42h_desde' in def) = 0 then
    novo := replace(def,
      'when extract(isodow from d) = 6 then round(par.jornada_sabado_horas * 60)',
      'when par.jornada_42h_desde is not null and d >= par.jornada_42h_desde then case when extract(isodow from d) = 6 then 0 when v_carga = 8 then 504 else round(v_carga * 60) end
                     when extract(isodow from d) = 6 then round(par.jornada_sabado_horas * 60)');
    if novo = def then raise exception 'trecho do _espelho_ponto não encontrado'; end if;
    execute novo;
  end if;
end $$;

-- Folha: divisor do valor-hora (210h nas competências a partir do início da nova jornada)
do $$
declare def text; novo text;
begin
  def := pg_get_functiondef('public.folha_previa(date,uuid)'::regprocedure);
  if position('divisor_horas_mes_42h' in def) = 0 then
    novo := regexp_replace(def,
      'valor_hora := round\(\(r\.sal \+ insalubridade \+ periculosidade\) / par\.divisor_horas_mes, 4\);',
      'valor_hora := round((r.sal + insalubridade + periculosidade) / (case when par.jornada_42h_desde is not null and $1 >= date_trunc(''month'', par.jornada_42h_desde)::date + case when extract(day from par.jornada_42h_desde) > 1 then interval ''1 month'' else interval ''0'' end then par.divisor_horas_mes_42h else par.divisor_horas_mes end), 4);');
    if novo = def then raise exception 'trecho do folha_previa não encontrado'; end if;
    execute novo;
  end if;
end $$;

-- Parâmetros: salvar a data de início
create or replace function public.dp_salvar_parametros(p jsonb)
 returns void language plpgsql security definer set search_path to 'public'
as $function$
begin
  if not tem_papel('admin','rh') then raise exception 'Apenas RH ou diretoria alteram os parâmetros'; end if;
  update dp_parametros set
    percentual_he_util = coalesce((p->>'percentual_he_util')::numeric, percentual_he_util),
    percentual_he_domingo = coalesce((p->>'percentual_he_domingo')::numeric, percentual_he_domingo),
    jornada_sabado_horas = coalesce((p->>'jornada_sabado_horas')::numeric, jornada_sabado_horas),
    tolerancia_minutos = coalesce((p->>'tolerancia_minutos')::int, tolerancia_minutos),
    salario_minimo = coalesce((p->>'salario_minimo')::numeric, salario_minimo),
    desconto_vt_pct = coalesce((p->>'desconto_vt_pct')::numeric, desconto_vt_pct),
    valor_passagem = coalesce((p->>'valor_passagem')::numeric, valor_passagem),
    ponto_inicio = case when p ? 'ponto_inicio' then nullif(p->>'ponto_inicio', '')::date else ponto_inicio end,
    jornada_42h_desde = case when p ? 'jornada_42h_desde' then nullif(p->>'jornada_42h_desde', '')::date else jornada_42h_desde end,
    inss_faixas = coalesce(p->'inss_faixas', inss_faixas),
    atualizado_por = auth.uid(), atualizado_em = now()
  where id = 1;
end $function$;
