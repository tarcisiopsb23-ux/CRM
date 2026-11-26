# Relatório: Armazenamento e Exibição de Métricas de Anúncios Meta Ads

## Resumo Executivo

O sistema **NÃO persiste** métricas de anúncios no banco de dados. A arquitetura atual é puramente **on-demand**: toda vez que o dashboard de performance é aberto, o frontend consulta a tabela `campaign_data` que é populada pelo n8n via webhook. Não existe lógica de "sincronização periódica automática" do lado das Edge Functions — a edge function `meta-ads-metrics` retorna dados direto da API do Meta sem salvar no banco, e a edge function `get-ads-metrics` também apenas retorna dados ao vivo sem persistir nada. O botão "Sync" individual por cliente aciona um webhook n8n configurado na organização, que é o responsável por gravar em `campaign_data`.

---

## 1. Tabelas de Armazenamento de Métricas no Banco

### Tabelas existentes (definidas em `supabase/migrations/00050_hub_performance_schema.sql`)

**`campaign_data`** — Dados brutos de campanhas por dia (granularidade: 1 linha por campanha × dia × plataforma)
```
id                    UUID PK
client_id             UUID FK → clients
organization_id       UUID FK → organizations
date                  DATE
platform              TEXT  ('meta', 'google', etc.)
campaign_id           TEXT  (nullable — adicionado depois via ALTER)
campaign_name         TEXT
objective             TEXT  (nullable — adicionado depois)
objective_metric_label TEXT (nullable)
objective_metric_value NUMERIC (nullable)
spend                 NUMERIC DEFAULT 0
clicks                INTEGER DEFAULT 0
impressions           INTEGER DEFAULT 0
reach                 INTEGER DEFAULT 0  (nullable — adicionado depois)
leads                 INTEGER DEFAULT 0
sales                 INTEGER DEFAULT 0
revenue               NUMERIC DEFAULT 0  (nullable — adicionado depois)
created_at            TIMESTAMPTZ
```
Índice crítico: `idx_campaign_data_client_id_date ON campaign_data(client_id, date)`

**`daily_metrics`** — Métricas diárias consolidadas (granularidade: 1 linha por cliente × dia)
```
id                UUID PK
client_id         UUID FK → clients
organization_id   UUID FK → organizations
date              DATE
total_spend       NUMERIC DEFAULT 0
total_leads       INTEGER DEFAULT 0
total_sales       INTEGER DEFAULT 0
total_revenue     NUMERIC (adicionado depois)
total_impressions INTEGER (adicionado depois)
total_clicks      INTEGER (adicionado depois)
cpl               NUMERIC DEFAULT 0
cpa               NUMERIC DEFAULT 0
roas              NUMERIC DEFAULT 0
created_at        TIMESTAMPTZ
```

**`client_integrations`** — Configurações de contas de anúncios conectadas (não contém métricas)
```
id                UUID PK
client_id         UUID FK → clients
organization_id   UUID FK → organizations
platform          TEXT  ('meta_ads', 'google', 'google_ads', etc.)
account_id        TEXT  (ID externo da conta, ex: act_123456)
access_token      TEXT  (criptografado)
refresh_token     TEXT
token_expires_at  TIMESTAMPTZ
last_sync_at      TIMESTAMPTZ
sync_status       TEXT  ('pending', 'syncing', 'success', 'error', 'no_data')
sync_error        TEXT
last_sync_records INTEGER
settings          JSONB
created_at / updated_at TIMESTAMPTZ
```

### Tabelas de métricas legadas/auxiliares (em `migrations/003_marketing_tables.sql` — Banco A, agência)
- `ad_accounts` — Contas de anúncios conectadas à organização (plataforma + account_external_id)
- `campaigns` — Campanhas importadas (campaign_external_id, budget, status, objetivo)
- `campaign_metrics` — Série temporal diária por campanha com colunas geradas (ctr, cpc, cpm, roas, cpa)

> **Atenção:** Essas tabelas (`ad_accounts`, `campaigns`, `campaign_metrics`) parecem ser uma estrutura mais antiga ou paralela. O dashboard de performance **não** as utiliza. O fluxo ativo é baseado em `campaign_data`.

### Tabelas de KPIs manuais (não são métricas de anúncios)
- `client_kpis` — KPIs customizados por cliente (nome, categoria, unidade, target_value)
- `client_kpi_history` — Histórico mensal de cada KPI (kpi_id, month_year, value)
- `client_conversation_kpis` — KPIs de conversas do bot (via `receive-client-kpis`)
- `client_agent_kpis` — KPIs por atendente

---

## 2. Como o Dashboard de Performance Busca os Dados

**Arquivo:** `c:\automacoes\CRM\src\pages\public-dashboard\PerformancePage.tsx`  
(C8 Control tem uma cópia idêntica em `src\pages\public-dashboard\PerformancePage.tsx`)

### Fluxo de dados:
1. `useClientReports(auth.organization_id, auth.id, stableDateRange, true)` — hook central em `useHubPerformance.ts`
2. Dentro do hook, chama `get_campaign_data_public(p_client_id, p_from, p_to)` — RPC SECURITY DEFINER para bypass de RLS no dashboard público
3. Se a RPC falhar, cai em query direta na tabela `campaign_data`
4. Os dados são agregados no frontend pela função `aggregateCampaigns()` que agrupa por `platform + campaign_id/campaign_name`

### Consultas paralelas no PerformancePage:
- `get_client_contracts_public` — para data de início do contrato
- `get_client_kpis_public` → `client_kpis` — KPIs customizados
- `get_client_kpi_history_public` → `client_kpi_history` — histórico mensal
- `get_campaign_data_public` → `campaign_data` — dados de campanhas (Meta Ads + Google Ads)
- `client_kpi_history` (query direta) — para KPIs manuais (__lead_manual, __sale_manual)
- `useCampaignDemographics` — dados demográficos (tabela `campaign_demographics`)

**Não há chamada direta a nenhuma Edge Function no dashboard de performance**. Todos os dados vêm do banco.

---

## 3. Hooks de KPI/Métricas

**`useHubPerformance.ts`** (`c:\automacoes\CRM\src\hooks\useHubPerformance.ts`) — Hook principal
- `useClientIntegrations(orgId, clientId)` — CRUD de `client_integrations` + `triggerSync`
- `useAllClientIntegrations(orgId)` — visão geral via RPC `get_client_integrations_overview`
- `useClientKPIs(orgId, clientId)` — queries em `client_kpis`
- `useClientReports(orgId, clientId, dateRange, usePublicRpc)` — queries em `campaign_data` + `daily_metrics`

**`useClientKPIs.ts`** (`c:\automacoes\CRM\src\hooks\useClientKPIs.ts`) — Hook auxiliar com upsert/update/remove
- Lê de `client_kpis` com filtros de `name NOT IN ('__lead_manual', '__sale_manual')`
- `useClientKPIHistory` — CRUD em `client_kpi_history`

**`useMetaAds.ts`** (`c:\automacoes\CRM\src\hooks\useMetaAds.ts`) — Chama `meta-ads-metrics` Edge Function
- **Não é usado no PerformancePage atual**. É um hook legado que chama a EF diretamente sem persistência.

---

## 4. Como o Botão de Sync Funciona

**Arquivo:** `c:\automacoes\CRM\src\components\c8control\C8AdIntegrationsTab.tsx`

### Fluxo do botão Sync (por cliente):
1. Usuário clica em "Sync" na integração Meta Ads ou Google Ads de um cliente específico
2. `triggerSync.mutate(integrationId)` é chamado (de `useClientIntegrations`)
3. O hook busca a URL do webhook n8n em `organization_integrations` (campo `config.adsWebhookUrl`) ou usa `VITE_N8N_WEBHOOK_SYNC_ADS`
4. Faz POST para o webhook n8n com `{ organization_id, client_id, integration_id }`
5. Atualiza `client_integrations.sync_status = 'syncing'`
6. Faz polling a cada 5s por até 120s verificando o campo `sync_status` no banco
7. Para o polling quando `sync_status === 'success'` ou `'error'`
8. **O n8n é o responsável por gravar os dados em `campaign_data` e atualizar `sync_status`**

### Escopo do sync:
- O botão individual envia `client_id` explicitamente → o n8n deve filtrar por esse cliente
- **Problema identificado:** não há garantia que o workflow n8n esteja filtrando pelo `client_id` recebido — se o n8n sincronizar todas as contas da organização ignorando o `client_id`, o botão individual estará erroneamente atualizando todos os clientes

---

## 5. Edge Functions de Sync de Pagamentos e Métricas de Anúncios

**`c8-sync-payments/index.ts`**  
Sincroniza pagamentos para a tabela `client_charges` do **Banco B** de cada cliente. **Não tem relação com métricas de anúncios.**

**`c8-sync-tenants/index.ts`** (não lido, mas pelo nome)  
Provavelmente sincroniza dados de tenants/clientes. **Não tem relação direta com métricas de anúncios.**

---

## 6. Edge Functions de Métricas de Anúncios

### `meta-ads-metrics/index.ts`
- **Função:** Busca insights do Meta via Marketing API
- **Autenticação:** JWT com `tenant_id`; busca token de `oauth_tokens` tabela
- **Persistência:** ❌ **NÃO persiste** — retorna dados ao vivo direto da API
- **Usado por:** `useMetaAds.ts` (legado, não usado no dashboard atual)

### `get-ads-metrics/index.ts`
- **Função:** Busca insights do Meta para **múltiplas contas** de uma organização
- **Autenticação:** Service role ou JWT; busca conexões de `meta_connections`
- **Persistência:** ❌ **NÃO persiste** — retorna resultados em JSON sem gravar no banco
- **Suporte a client_id:** Sim — aceita `client_id` opcional para filtrar uma conta específica
- **Lida com prefixo act_:** Sim — função `actId()` garante o prefixo
- **Período:** Suporta `date_from/date_to` ou `date_preset` (padrão: `last_30d`)
- **Usado por:** Nenhum hook frontend identificado — aparentemente chamado pelo n8n

---

## 7. `receive-client-kpis`

**Arquivo:** `c:\automacoes\C8 Control\supabase\functions\receive-client-kpis\index.ts`

- **Propósito:** Receber KPIs de conversas do chatbot/atendimento (WhatsApp, Instagram, Facebook) enviados pelo n8n do **cliente**
- **Autenticação:** Header `x-api-key` validado contra `client_api_keys`
- **Persiste em:**
  - `client_conversation_kpis` — conversas, bot_finished, human_transfer, leads_identified, conversions por dia/canal/campanha
  - `client_agent_kpis` — métricas por atendente (conversations_started, finished, conversions)
- **Não tem relação com Meta Ads**

---

## Conclusões e Recomendações

### Situação atual
| Aspecto | Situação |
|---|---|
| Persistência de métricas de anúncios | ❌ Não existe — apenas via n8n |
| Período suportado no dashboard | Apenas o dateRange selecionado pelo usuário |
| Dados históricos desde a criação | ❌ Não disponíveis (dependem do n8n ter gravado) |
| Sync por cliente específico | ✅ Implementado no frontend (envia client_id) |
| Sync global (todos os clientes) | ❌ Não existe — precisa ser criado |
| Aviso de erro de sync por cliente | ✅ sync_error e sync_status na UI |
| Visão geral de erros no C8 Control | ❌ Não existe — precisa ser criado |

### Recomendações para a feature solicitada

1. **Persistência do histórico completo ("desde a criação"):**
   - O n8n precisa fazer backfill ao conectar uma nova conta: buscar todos os dados desde `account.created_time` até hoje
   - `get-ads-metrics` suporta `date_from/date_to` → o n8n pode chamar em chunks mensais para não estourar o rate limit da API do Meta
   - Usar `ON CONFLICT (client_id, date, platform, campaign_id)` em `campaign_data` para upsert idempotente
   - **Adicionar constraint UNIQUE** em `campaign_data(client_id, date, platform, campaign_id)` que ainda não existe

2. **Filtro de data no dashboard ("máximo" como no Gerenciador de Anúncios):**
   - Implementar na UI um range preset "Máximo" que usa `contract_start_date` como `from` e hoje como `to`
   - Os dados precisam estar em `campaign_data` para qualquer período histórico consultado

3. **Sync por cliente (garantir escopo correto):**
   - O frontend já envia `client_id` ao webhook — verificar se o n8n está usando esse parâmetro para filtrar e gravar apenas para aquele cliente
   - Adicionar `integration_id` no payload (já enviado) e verificar se o n8n atualiza `sync_status` via `integration_id`

4. **Sync geral com relatório de erros no C8 Control:**
   - Criar botão "Sincronizar Tudo" no C8 Control que chama um novo endpoint n8n (ou chama `get-ads-metrics` para toda a organização)
   - Depois da sincronização, agregar erros de `client_integrations.sync_error` onde `sync_status = 'error'`
   - A tabela `client_integrations` já tem os campos necessários (`sync_status`, `sync_error`, `last_sync_at`)

5. **Falta de migration para `campaign_data` UNIQUE constraint:**
   - `campaign_data` não tem constraint de unicidade — inserções duplicadas são possíveis
   - Criar migration: `ALTER TABLE campaign_data ADD CONSTRAINT campaign_data_unique UNIQUE (client_id, date, platform, campaign_id)`
   - Mas antes: verificar se há dados duplicados existentes para evitar falha na criação do índice

6. **`campaign_data` tem campos adicionados via ALTER (não na migration original):**
   - Campos como `campaign_id`, `objective`, `reach`, `revenue`, `objective_metric_label/value` existem no TypeScript mas não na migration `00050_hub_performance_schema.sql`
   - Criar migration complementar para documentar essas colunas

### Referências de código

- Schema principal: `c:\automacoes\CRM\supabase\migrations\00050_hub_performance_schema.sql`
- Tipos TypeScript: `c:\automacoes\CRM\src\types\hub_performance.ts`
- Hook central: `c:\automacoes\CRM\src\hooks\useHubPerformance.ts`
- Componente de sync: `c:\automacoes\CRM\src\components\c8control\C8AdIntegrationsTab.tsx`
- EF de busca multi-conta: `c:\automacoes\C8 Control\supabase\functions\get-ads-metrics\index.ts`
- EF legada (sem persistência): `c:\automacoes\C8 Control\supabase\functions\meta-ads-metrics\index.ts`
