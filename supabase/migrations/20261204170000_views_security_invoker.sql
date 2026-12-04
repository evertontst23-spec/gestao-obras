-- Força as views v_contracheques e v_pagamentos a rodarem com os privilégios
-- de quem consulta (security_invoker), não do dono do banco.
--
-- Por padrão, uma view sem "with (security_invoker = true)" roda como
-- SECURITY DEFINER, o que ignora as políticas RLS das tabelas por baixo.
-- Nestas duas, isso deixaria qualquer usuário logado ver contracheques e
-- pagamentos de todos os funcionários, não só os permitidos pelo papel/obra.
--
-- A v_pagamentos foi criada com security_invoker em 21/10, mas a migration
-- de 20/11 recriou sem a opção e apagou a proteção. A v_contracheques nunca
-- teve. Aqui recriamos as duas e colocamos a opção de volta.
--
-- Nada muda nas colunas, na definição ou no uso pelas telas.

alter view public.v_pagamentos    set (security_invoker = true);
alter view public.v_contracheques set (security_invoker = true);

notify pgrst, 'reload schema';
