-- Fase 0: marca as duas views de folha (v_contracheques e v_pagamentos) como
-- SECURITY INVOKER. Sem isso, a view roda com permissoes do dono e pode
-- vazar linhas que a RLS da tabela base bloquearia.
--
-- Nao altera a definicao SQL das views, so o modo de resolucao de permissoes.
-- A migracao 20261204170000 ja fez isso para outras views; estas duas foram
-- descobertas depois pela auditoria _views_security_status() em 08/12.

alter view public.v_contracheques set (security_invoker = true);
alter view public.v_pagamentos    set (security_invoker = true);
