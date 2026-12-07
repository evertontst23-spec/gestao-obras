-- Alerta no sino: quando faltam 2 dias ou menos para o fim de cada bloco do
-- contrato de experiencia (45 e 90 dias) dos CLT da CAD, cria uma notificacao
-- para o RH e Admin. Rodada junto com gerar_alertas() de hora em hora.
--
-- Chave unica por funcionario + data + fase, para nao duplicar no mesmo dia.

create or replace function _alertas_experiencia_clt()
returns void
language plpgsql
security definer
set search_path = public
as $$
declare r record; dias int;
begin
  for r in
    select f.id, f.nome, f.data_admissao
      from funcionarios f
      join empregadores e on e.id = f.empregador_id
     where f.ativo = true
       and f.vinculo = 'clt'
       and e.nome = 'CAD'
       and f.data_admissao is not null
  loop
    dias := (hoje() - r.data_admissao)::int;
    -- Faltam até 2 dias para o fim do 1º bloco (dia 45) — prorrogar ou desligar
    if 45 - dias between 0 and 2 then
      perform _notificar_papeis(
        array['rh','admin'],
        'experiencia_prorrogar',
        format('%s — contrato de experiência vence em %s dia(s)',
          r.nome, (45 - dias)),
        'Prorrogue por mais 45 dias (2ª experiência) ou desligue antes do dia 45.',
        '/dp/experiencia?foco=alerta',
        'exp45:' || r.id::text || ':' || hoje()::text);
    end if;
    -- Faltam até 2 dias para o fim do 2º bloco (dia 90) — efetivar ou desligar
    if 90 - dias between 0 and 2 then
      perform _notificar_papeis(
        array['rh','admin'],
        'experiencia_efetivar',
        format('%s — contrato de experiência vence em %s dia(s)',
          r.nome, (90 - dias)),
        'Efetive ou desligue antes do dia 90. Depois disso vira contrato indeterminado (multa 40% FGTS + aviso prévio).',
        '/dp/experiencia?foco=alerta',
        'exp90:' || r.id::text || ':' || hoje()::text);
    end if;
  end loop;
end;
$$;

-- Acrescenta a chamada ao final de gerar_alertas, mantendo tudo que ja existe.
create or replace function gerar_alertas()
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare n int; v_hoje date := hoje(); v_antes int; r record;
begin
  n := _gerar_alertas_obra();
  select count(*) into v_antes from notificacoes;

  select count(*) filter (where vencimento < v_hoje) as vencidas,
         count(*) filter (where vencimento between v_hoje and v_hoje + 3) as proximas,
         coalesce(sum(valor) filter (where vencimento between v_hoje and v_hoje + 3), 0) as valor
    into r
    from lancamentos
   where status = 'aberto' and tipo = 'despesa' and not restrito;

  if r.vencidas > 0 then
    perform _notificar_papeis(array['financeiro','admin'], 'conta_vencida',
      format('%s conta(s) a pagar vencida(s)', r.vencidas),
      'Regularize ou reprograme o vencimento.',
      '/financeiro/lancamentos?situacao=vencidos', 'cv:' || v_hoje);
  end if;
  if r.proximas > 0 then
    perform _notificar_papeis(array['financeiro'], 'conta_vencer',
      format('%s conta(s) vencem em até 3 dias', r.proximas),
      'Total ' || _brl(r.valor),
      '/financeiro/lancamentos?situacao=abertos', 'cp:' || v_hoje);
  end if;

  for r in
    select b.id, b.numero, o.codigo
      from boletins_medicao b
      join obras o on o.id = b.obra_id
     where b.status = 'aberto'
       and b.criado_em < now() - interval '5 days'
  loop
    perform _notificar_papeis(array['financeiro','admin'], 'bm_aprovar',
      format('%s de %s aberto há mais de 5 dias', _cod_bm(r.numero), r.codigo),
      'Aprove ou cancele a medição.',
      '/financeiro/medicoes/' || r.id, 'bm:' || r.id || ':' || v_hoje);
  end loop;

  -- Novo: alertas de contrato de experiência CLT
  perform _alertas_experiencia_clt();

  return n + (select count(*) from notificacoes) - v_antes;
end;
$$;

notify pgrst, 'reload schema';
