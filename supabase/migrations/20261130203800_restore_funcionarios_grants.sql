-- Restaura os grants SELECT e UPDATE do role authenticated na tabela
-- funcionarios. Esses grants são necessários para as policies RLS
-- (func_sel, func_upd, func_ins) funcionarem — sem o grant base, o
-- Postgres bloqueia antes do RLS chegar a ser avaliado.
--
-- Perdemos esses grants em algum momento desta sessão (provável efeito
-- colateral de um ALTER TABLE combinado com um REVOKE em outra tabela).
-- A policy em si continuava correta, mas a query da aplicação voltava
-- com 'permission denied for table funcionarios'.

grant select, update on public.funcionarios to authenticated;
