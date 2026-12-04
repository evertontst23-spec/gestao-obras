-- Amplia os valores aceitos em funcionarios.vinculo para cobrir também
-- pessoal PJ (prestador de serviço) e por acordo informal (vigia da Praça
-- da Bandeira, Laércio, etc.). Estes NÃO entram na folha CLT da contabilidade
-- e são somados à parte no Fechamento Mensal.

alter table funcionarios drop constraint if exists funcionarios_vinculo_check;
alter table funcionarios add constraint funcionarios_vinculo_check
  check (vinculo in ('clt','clt_parceira','terceirizado','pj','acordo','estagio','autonomo'));

comment on column funcionarios.vinculo is
  'Tipo de vínculo. clt: regime CLT da CAD. clt_parceira: CLT de empresa parceira (Mundial/A2). terceirizado: outra empresa (IDERES, Fênix). pj: prestador por contrato de PJ (Amanda, Gemerson). acordo: pagamento combinado por fora (Marcelo, Laércio).';

-- Marca os 4 casos conhecidos
update funcionarios set vinculo = 'pj'
  where (nome ilike 'AMANDA JONAS%' or nome ilike 'GEMERSON%') and vinculo = 'clt';

update funcionarios set vinculo = 'acordo'
  where (nome ilike 'MARCELO DE ALMEIDA%' or nome ilike 'LAÉRCIO%' or nome ilike 'LAERCIO%') and vinculo = 'clt';
