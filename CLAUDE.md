# Gestão de Obras — contexto do sistema

Sistema web de gestão de obras de uma construtora: planejamento, execução no canteiro, suprimentos (compras), pessoal (ponto, folha, EPI), segurança do trabalho e financeiro.
O acesso é criado pela diretoria; não existe cadastro público.

> Este arquivo foi gerado a partir da leitura (somente leitura) do banco Supabase e do que aparece no Netlify.
> O código-fonte (GitHub) ainda não foi lido. Tudo marcado com **[confirmar]** precisa ser verificado no repositório.

## Infraestrutura

| Peça | Detalhe |
|---|---|
| Site | https://cad-gestao-obras.netlify.app (projeto Netlify `cad-gestao-obras`) |
| Front-end | Next.js (App Router, pasta `_next/static/chunks/app/...`), PWA para celular |
| Deploy | Netlify, a partir do GitHub, branch `main`. Cada push na `main` publica em produção |
| Repositório | https://github.com/evertontst23-spec/gestao-obras (branch `main`; **público**). Existe também `Gestaodeobras`, antigo (último push em 06/10/2026), provavelmente a versão anterior |
| Stack | Next.js 15.5 + React 19 + TypeScript + Tailwind; Supabase (Postgres, Auth, Storage, Realtime); `exceljs`, `@e965/xlsx`, `jszip` |
| Testes | `npm run test:db` (495 verificações das regras no banco) e `npm run test:planilha` |
| Banco | Supabase, projeto `gestao-obras`, ref `glhowwqcedntkxqbyakw`, região sa-east-1, Postgres 17 |
| Organização Supabase | `evertontst23-spec's Org` (plano Free) |
| Segundo projeto Supabase | `cad-engenharia-sst` (ref `fraqghktmzfxtvznuasx`, us-west-2), **pausado**. O código aponta para o bucket `fichas-admissao` dele (`src/app/(app)/cadastros/acoes.ts`), e a Edge Function `copiar-fichas` copia as fichas. Ou seja, ele **faz parte do fluxo da ficha de admissão online** (`contratacaoccad.netlify.app`) |
| Edge Function | `copiar-fichas` (ativa, `verify_jwt = true`) |
| Extensões em uso | `pg_cron`, `supabase_vault`, `pgcrypto`, `uuid-ossp`, `pg_stat_statements` |

### Variáveis de ambiente no Netlify (só os nomes; nunca registrar valores)
- `NEXT_PUBLIC_SITE_URL`
- `NEXT_PUBLIC_SUPABASE_URL`
- `NEXT_PUBLIC_SUPABASE_ANON_KEY`
- `SUPABASE_SERVICE_ROLE_KEY` (secreta; acesso total ao banco, só no servidor)
- `CRON_SECRET` (secreta; indica rotas ou tarefas agendadas protegidas)

Pendência: confirmar que o começo da `NEXT_PUBLIC_SUPABASE_URL` é `glhowwqcedntkxqbyakw`.

## Perfis de acesso (enum `papel_usuario`)
`admin`, `engenheiro`, `encarregado`, `compras`, `almoxarifado`, `seguranca`, `rh`, `financeiro`.
Além do papel, `perfis` tem as flags `coordenador_compras` (limite de alçada em `compras_parametros.limite_coordenador`) e `tema` (`claro`, `escuro`, `petroleo`, `cad`).
Existe a tabela `acesso_restrito` (usuários com acesso a lançamentos marcados como `restrito`).
`perfis.id` referencia `auth.users.id` (Supabase Auth).

## Módulos e tabelas (71 tabelas no schema `public`, todas com RLS ativada)

### 1. Obras e execução
- `obras` (contrato, orçamento, impostos e retenções, `situacao`, `arquivada`), `obra_membros`, `etapas`
- `tarefas`, `tarefa_eventos`, `reprogramacoes`, `impedimentos`
- `diario_obra` (RDO, com `frentes`), `diario_tarefas`
- `anexos` (fotos e arquivos; categorias geral, execução, correção, não conformidade)

### 2. Planilha e medição
- `planilhas` (importação da planilha contratual), `planilha_itens` (hierarquia grupo/serviço via `pai_id`, `raiz_id`)
- `medicoes`, `boletins_medicao`, `bm_itens` (retenção técnica, ISS, INSS, valor líquido)

### 3. Qualidade
- `nao_conformidades`, `nc_eventos` (gravidade leve, moderada, grave)

### 4. Suprimentos (compras)
Fluxo: solicitação → aprovação → estoque ou cotação → ordem de compra → entrega/coleta → pagamento.
- `solicitacoes`, `solicitacao_itens`, `item_eventos`, `entregas`
- `cotacoes`, `cotacao_itens`, `cotacao_propostas`, `cotacao_precos`, `cotacao_envios` (WhatsApp), `cotacoes_excluidas`
- `ordens_compra`, `oc_itens`, `oc_documentos`, `oc_eventos`
- `fornecedores`, `insumos`, `compras_parametros`
- Almoxarifado: `estoque_movimentos`, `cautelas` (empréstimo de ferramentas)

### 5. Pessoal (DP)
- `funcionarios` (inclui `face_descritor` e consentimento de biometria), `funcionario_documentos`, `funcionario_acessos`, `funcoes`, `funcao_historico`, `empregadores`
- Ponto: `registros_ponto` (com `hash` e `hash_anterior`, encadeado), `ponto_desconsideracoes`, `ponto_contestacoes`, `biometria_consentimentos`, `feriados`, `dp_parametros`
- Admissão: `links_admissao` (links sem login), `espera_candidatos` (banco de espera)
- Folha e benefícios: `folhas`, `contracheques`, `beneficio_competencias`, `beneficio_linhas`, `atestados`

### 6. Segurança do trabalho
- `epi_entregas`, `epi_entrega_itens`, `epi_pendentes`, `dds` (diálogo diário de segurança), `dds_presencas`, `ordens_servico`

### 7. Financeiro
- `lancamentos` (contas a pagar e receber, com PIX, boleto, comprovante e `restrito`)
- `pagamentos`, `pagamento_itens` (pagamentos em lote a funcionários e empregadores)
- `notas_despesa`, `categorias_nota`, `transferencias_custo`

### 8. Sistema
- `notificacoes`, `auditoria` (antes/depois em JSON)

## Estados importantes (enums)
- `situacao_obra`: planejamento, em_andamento, paralisada, concluida, cancelada
- `status_tarefa`: pendente, aguardando_confirmacao, programado, em_andamento, aguardando_material, paralisado, concluido_encarregado, aguardando_validacao, aprovado
- `status_solicitacao`: aguardando_aprovacao, aprovada, rejeitada, em_atendimento, concluida, cancelada
- `status_material`: solicitado, aguardando_aprovacao, aprovado, disponivel_estoque, em_cotacao, compra_autorizada, comprado, em_transporte, parcialmente_entregue, entregue, cancelado
- `status_medicao`: lancada, validada, rejeitada
- `status_nc`: aberta, em_correcao, corrigida, verificada, cancelada
- `prioridade`: baixa, normal, alta, urgente
- `causa_atraso`: falta_material, mao_de_obra, clima, equipamento, projeto, cliente, interferencia, outro

## Migrations
84 migrations em ordem cronológica (de `20261017193853_schema` a `20261204134707_vinculo_pj_acordo_v2`). As primeiras separam schema, regras, fluxos e segurança. Depois vêm incrementos por assunto: suprimentos, EPI, benefícios, ponto, folha, contracheques, pagamentos e lançamentos.
Regra: toda mudança de banco entra como migration versionada no repositório (`supabase/migrations`), nunca direto no painel. Hoje o histórico existe no banco; **[confirmar]** se os arquivos existem no repositório.

## Dados sensíveis (LGPD)
O banco contém CPF, RG, conta bancária, PIX, atestados com CID, documentos de funcionários, biometria facial, folha de pagamento e contracheques. Portanto:
- Nunca expor `SUPABASE_SERVICE_ROLE_KEY` no navegador nem em logs, chat ou commits.
- Não desativar RLS em nenhuma tabela. Toda tabela nova nasce com RLS e políticas por papel.
- Não copiar dados reais de funcionários para ambientes de teste sem anonimizar.
- Consultas de investigação devem ser só de leitura. Alterações em produção só com aprovação explícita.

## Regras de trabalho com IA neste repositório
1. Trabalhar sempre em **branch** própria e abrir PR. Nunca commitar direto na `main` (ela publica em produção, com o sistema em uso).
2. Antes de mudar schema, inspecionar as tabelas existentes e criar migration; testar em branch do Supabase ou projeto de teste.
3. Não rodar duas contas/ferramentas de IA alterando o mesmo recurso ao mesmo tempo.
4. Nunca pedir ou registrar chaves e tokens. Usar apenas os nomes das variáveis.
5. Atualizar este arquivo quando a arquitetura ou as regras mudarem.

## Estrutura do código (`src/`)
- `middleware.ts`: sessão e proteção de rotas
- `lib/`: clientes Supabase (navegador, servidor e admin), `c6/` (integração/arquivos do banco C6), `pagamentos/`, `xlsx/` (leitura de planilhas)
- `components/` (inclui `cad/`): UI, formulários, navegação por perfil, Gantt, upload de fotos
- `app/(app)/`: painel, obras, qualidade, tarefas, campo (encarregado, celular), materiais, suprimentos, almoxarifado, cadastros, sst, dp, financeiro, diario, usuarios, notificacoes, aparencia, menu
- `app/p/ponto` e `app/p/admissao`: páginas públicas (sem login) para o funcionário bater ponto e para a admissão. Exigem atenção redobrada de segurança
- `app/api/cron/alertas/route.ts`: chama a função `gerar_alertas` do banco; protegida por `Authorization: Bearer <CRON_SECRET>`. É a alternativa ao `pg_cron`
- As regras de negócio ficam **no banco** (funções, gatilhos e RLS). A tela não é a barreira de segurança
- Documentação do repositório: `docs/ARQUITETURA.md`, `docs/IMPLANTACAO.md`
- Migrations: o repositório tem 88 arquivos em `supabase/migrations`; o banco registra 84 (os nomes e as datas diferem). **[confirmar]** se há alguma migration ainda não aplicada

## Pendências de levantamento
- [ ] **Reativar ou decidir sobre o projeto `cad-engenharia-sst` (pausado)**: se a ficha online depende dele, enquanto pausado os candidatos não conseguem enviar a ficha
- [ ] **Repositório é público**: avaliar torná-lo privado (contém regras de negócio, estrutura completa do banco e dados de teste). Na checagem não achei chaves nem arquivos `.env` commitados
- [ ] Confirmar `NEXT_PUBLIC_SUPABASE_URL` = projeto `glhowwqcedntkxqbyakw`
- [ ] Listar tarefas do `pg_cron` no banco (o README cita alertas de hora em hora)
- [ ] Ler políticas RLS e funções RPC (por exemplo as de lançamento com PIX e baixa em lote)
- [ ] Ler o código da Edge Function `copiar-fichas` e para que ela serve
- [ ] Conferir buckets do Storage (anexos, documentos, contracheques)
- [ ] Rodar os avisos de segurança e desempenho do Supabase (advisors)
- [ ] Revogar acessos da conta Claude antiga ao concluir a migração
