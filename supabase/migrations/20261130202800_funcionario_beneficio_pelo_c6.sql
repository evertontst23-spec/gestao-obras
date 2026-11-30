-- Flag para quando um funcionário da CAD (com CNPJ) precisa ser pago pelos
-- benefícios por fora da Flash, via Pix pelo C6 (ex.: recém-admitido ainda
-- não cadastrado no portal da Flash, ou qualquer caso individual).
alter table public.funcionarios
  add column if not exists beneficio_pelo_c6 boolean not null default false;

comment on column public.funcionarios.beneficio_pelo_c6 is
  'Quando true, o funcionário sai da planilha Flash de benefícios e vai para o grupo dos pagos pelo C6 (um a um), mesmo que o empregador tenha CNPJ.';
