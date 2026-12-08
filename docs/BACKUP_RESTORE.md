# Backup e restore do banco Supabase

Este documento é o **runbook de emergência**. Se a base do Supabase for perdida (projeto deletado, corruptão, ransomware, erro humano) estes passos recuperam os dados do último backup verificável.

## Onde ficam os backups

- **Local:** bucket `cad-backups` no Cloudflare R2 (conta Cloudflare da CAD).
- **Pasta:** `weekly/`
- **Nome dos arquivos:** `supabase-<YYYY-MM-DD_HHMMSS>.sql.gz` em UTC.
- **Retenção:** 90 dias. Backups mais antigos são removidos automaticamente.
- **Frequência:** toda segunda-feira às 05:00 UTC (02:00 BRT) via GitHub Action `.github/workflows/backup-supabase.yml`.

Também é possível rodar o backup sob demanda: **Actions → Backup Supabase → Run workflow**.

## O que está incluído

O dump exclui schemas internos do Supabase (`auth`, `storage`, `realtime`, `supabase_functions`, `net`), porque são reconstruídos pelo próprio Supabase na hora de recriar o projeto. Fica com:

- Schema `public` inteiro (todas as 72 tabelas, 19 views, 272 funções).
- Grants e policies RLS.
- Dados.

**O que NÃO está no backup:**

- Usuários do `auth.users` (precisam ser recriados; o campo `usuario_id` nas tabelas vai apontar para IDs que não existem mais até refazer o convite).
- Arquivos no Storage (fotos, documentos). Aquele backup é separado — configurar depois.
- Edge Functions.

## Restore passo a passo

### Opção A — Restaurar sobre o mesmo projeto Supabase

Use quando a corrupção foi lógica (alguém rodou um DROP errado) e o projeto Supabase ainda existe.

```bash
# 1. Baixe o dump mais recente do R2
aws s3 ls s3://cad-backups/weekly/ --endpoint-url https://<account-id>.r2.cloudflarestorage.com
aws s3 cp s3://cad-backups/weekly/supabase-<stamp>.sql.gz ./ \
  --endpoint-url https://<account-id>.r2.cloudflarestorage.com

# 2. Confira a integridade
gunzip -t supabase-<stamp>.sql.gz

# 3. Dropar e recriar schema public (VAI APAGAR TUDO que está lá)
#    Pegar connection string em: Dashboard -> Settings -> Database -> URI (pooler 6543)
psql "$DB_URL" -c "drop schema if exists public cascade; create schema public;"

# 4. Restaurar
gunzip -c supabase-<stamp>.sql.gz | psql "$DB_URL"

# 5. Verificar
psql "$DB_URL" -c "select count(*) from funcionarios;"
```

### Opção B — Restaurar em projeto Supabase novo

Use quando o projeto Supabase antigo não existe mais.

```bash
# 1. Criar projeto novo em sa-east-1 (sao paulo) no Dashboard do Supabase.
# 2. Aplicar todas as migrations:
cd gestao-obras
supabase link --project-ref <novo-ref>
supabase db push

# 3. Baixar o dump mais recente (como na Opção A, passos 1-2).

# 4. Restaurar apenas os DADOS (schema ja existe das migrations).
#    Para isso, filtrar o dump só nas linhas COPY:
gunzip -c supabase-<stamp>.sql.gz | grep -E '^(COPY|SELECT pg_catalog.setval|SET)' | psql "$DB_URL"

# OU, mais seguro: restaurar o dump inteiro em um banco descartavel e usar pg_dump --data-only
#   para extrair so os dados.
```

### Opção C — Restaurar UMA tabela

Use quando só uma tabela precisa voltar a um estado anterior (ex.: alguém apagou linhas que não devia).

```bash
# 1. Baixar e descompactar o dump.
gunzip supabase-<stamp>.sql.gz

# 2. Extrair o bloco COPY da tabela especifica.
#    O bloco começa com "COPY public.<tabela>" e termina em "\.".
awk "/^COPY public.lancamentos/,/^\\\\\\.\$/" supabase-<stamp>.sql > lancamentos.sql

# 3. Em uma janela de manutencao, fazer backup da tabela atual + restaurar:
psql "$DB_URL" <<'EOF'
begin;
alter table public.lancamentos rename to lancamentos_bak_$(date +%Y%m%d);
create table public.lancamentos (like lancamentos_bak_$(date +%Y%m%d) including all);
EOF

psql "$DB_URL" < lancamentos.sql
psql "$DB_URL" -c "commit;"
```

## Teste de restore (obrigatório trimestral)

Para o backup servir como garantia, ele precisa ser testado. **Agendado: toda primeira semana de março, junho, setembro e dezembro.**

Procedimento:

1. Criar um projeto Supabase **descartável** em `sa-east-1` (plano Free serve).
2. Aplicar `supabase db push` para colocar o schema.
3. Baixar o dump mais recente e restaurar com Opção B.
4. Rodar as queries de sanidade:
   ```sql
   -- Contagens devem bater ou estar muito próximas das do produção na data do backup
   select 'funcionarios' as tabela, count(*) from funcionarios union all
   select 'contracheques', count(*) from contracheques union all
   select 'lancamentos', count(*) from lancamentos union all
   select 'obras', count(*) from obras;
   ```
5. Testar que `folha_previa('2026-11-01', null)` roda sem erro.
6. Deletar o projeto descartável.
7. Marcar no quadro de operação (planilha ou Notion): "Restore testado em `<data>`, backup de `<stamp>`, OK."

## Credenciais de acesso ao R2

As credenciais do R2 estão em **GitHub → Settings → Secrets → Actions** do repositório (apenas admin do repo vê). Para operação manual (download do backup em uma emergência), o superadmin tem acesso via console da Cloudflare.

Se as credenciais vazarem: **rotacionar imediatamente** no Cloudflare Dashboard → R2 → Manage R2 API Tokens, e atualizar o secret no GitHub.
