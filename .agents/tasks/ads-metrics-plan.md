# Implementation Plan — Ads Metrics Pipeline

> Decomposição em 3 FEATs sequenciais. Ver artefatos FEAT em
> `.agents/tasks/ads-metrics-impl/`. O plano abaixo é a versão narrativa;
> os JSONs são a fonte autoritativa para os coders.

---

## Decisões de design

**Chave única em campaign_data:** a migration 00174 do projeto já criou
`campaign_data_unique_campaign_id UNIQUE (client_id, platform, date, campaign_id)`.
A migration 174 do diretório `migrations/` vai verificar que a constraint já
existe antes de tentar criar — usará `IF NOT EXISTS` via `DO $$` no catálogo
`pg_constraint`, e se não existir cria. Não remove dados; apenas elimina
duplicatas mantendo a linha mais recente por `created_at`.

**Nova RPC `upsert_campaign_data_batch`:** a RPC existente
`upsert_campaign_data(jsonb)` opera com um loop, sem retorno de contagem.
Cria-se uma nova função com mesmo padrão mas retornando `{inserted, updated,
total}`, compatível com o monitoring de sync status.

**Backfill sob demanda:** o `trigger-ads-sync` tem dois modos:
1. **Sync incremental** (padrão) — `date_from = created_at da integração` até
   hoje. Usado sempre, incluindo primeira sync. Elimina a dependência de
   `contracts.start_date`.
2. **Backfill de campanha específica** — acionado quando o body inclui
   `campaign_ids[]` + `backfill=true`. Busca desde o `created_time` da campanha
   na Meta API (endpoint `/{campaign_id}?fields=created_time`) até hoje.
   Retorna os dados dia×campanha e faz upsert. Esse modo é chamado pelo botão
   "Backfill" na UI.

**Período "Máximo" no PerformancePage:** o seletor fica em
`PublicDashboardHeader.tsx` (componente `PeriodDropdown`), não dentro de
`PerformancePage.tsx`. A opção "Máximo" precisa de `contractStartDate`, que
vive no estado do `PerformancePage`. A solução é expor `contractStartDate` via
`searchParams` indiretamente: o botão "Máximo" em `PerformancePage` define
`from=contractStartDate` e `to=hoje` via `setSearchParams` — um botão local
dentro da página, não no header, pois o header não tem acesso ao state do
contrato. O texto do banner "Use o filtro no canto superior direito" se mantém
coerente porque o botão Máximo fica na própria área de zero-data da página.

---

## FEAT-001 — Migrations DB

### Item 1: Migration 174 — UNIQUE constraint idempotente em campaign_data
- Verifica via `pg_constraint` se `campaign_data_unique_per_day` existe em
  `(client_id, date, platform, campaign_id)`.
- Se não existir: remove duplicatas mantendo a linha com `MAX(created_at)` por
  chave, depois cria a constraint.
- Se já existir: no-op.
- **Arquivo:** `c:\automacoes\C8 Control\migrations\174_campaign_data_unique.sql`
- **Registrar:** `schema_migrations` version `'174_campaign_data_unique'`
- **Verificar:** executar o SQL duas vezes no editor Supabase — sem erro na 2ª.

### Item 2: Migration 175 — RPC `upsert_campaign_data_batch`
- `CREATE OR REPLACE FUNCTION public.upsert_campaign_data_batch(p_records JSONB)`
- Loop sobre o array; para cada registro faz INSERT com `ON CONFLICT
  (client_id, platform, date, campaign_id) DO UPDATE`.
- Rastreia `inserted` e `updated` via variáveis locais (incrementa `inserted`
  quando `NOT FOUND` → usa `GET DIAGNOSTICS`; `updated` = total − inserted).
- Retorna `JSONB`: `{"inserted": N, "updated": M, "total": T}`.
- `GRANT EXECUTE TO service_role`.
- **Arquivo:** `c:\automacoes\C8 Control\migrations\175_upsert_campaign_data_batch.sql`
- **Registrar:** `schema_migrations` version `'175_upsert_campaign_data_batch'`
- **Verificar:** `SELECT upsert_campaign_data_batch('[{"client_id":...}]'::jsonb)` retorna JSON válido.

---

## FEAT-002 — Edge Functions

### Item 3: Reescrever get-ads-metrics/index.ts
Adicionar ao body existente sem quebrar campos atuais:
```ts
persist?: boolean
update_sync_status?: boolean
integration_id?: string
```

Adicionar 4º fetch interno em `fetchInsights` para `by_campaign_day`:
```
GET /{accountId}/insights
  ?fields=campaign_id,campaign_name,spend,impressions,clicks,actions,action_values
  &level=campaign
  &time_increment=1
  &${periodParam}
  &limit=500
  &${base}
```
Resultado incluído em `InsightsResult` como `by_campaign_day?: unknown[]`.

No handler, após coletar `results`, quando `persist === true`:
1. Mapear `by_campaign_day` de cada resultado sem erro para registros
   `campaign_data` (campos: `client_id`, `organization_id`, `platform='meta'`,
   `date`, `campaign_id`, `campaign_name`, `spend`, `impressions`, `clicks`,
   `leads` = getAction(actions,'lead'), `revenue` = getActionValue(action_values,'purchase')).
2. Chamar RPC `upsert_campaign_data_batch` com o array acumulado.
3. Se `update_sync_status && integration_id`: UPDATE `client_integrations SET
   sync_status='success', last_sync_at=now(), last_sync_records=N WHERE
   id=integration_id`.
4. Se erro na busca de uma conta: UPDATE `sync_status='error',
   sync_error=message WHERE id=integration_id`.

Manter `actId()` existente (já correto — ignora prefixo se já tem `act_`).

- **Arquivo:** `c:\automacoes\C8 Control\supabase\functions\get-ads-metrics\index.ts`
- **Verificar:** POST com body `{organization_id, date_from, date_to, persist:false}` retorna mesmo payload de antes; POST com `persist:true` retorna `{..., persisted: {inserted, updated}}`.

### Item 4: Nova EF trigger-ads-sync
Criar do zero:
```
POST /trigger-ads-sync
Headers: Authorization: Bearer <user JWT>
Body: {
  integration_id?: string,
  organization_id: string,
  client_id?: string,
  date_from?: string,
  date_to?: string,
  date_preset?: string,
  backfill?: boolean,
  campaign_ids?: string[]
}
```

**Fluxo padrão (backfill=false ou ausente):**
1. Autentica: verifica `Authorization` header; extrai JWT e verifica com
   `supabase.auth.getUser(token)`.
2. Busca integração: se `integration_id` fornecido, resolve `client_id` e
   `account_id` de `client_integrations`.
3. Calcula período: `date_from = created_at da integração` (campo
   `client_integrations.created_at`), `date_to = today`. Se `date_from`/`date_to`
   forem fornecidos no body, usa eles (override manual).
4. Atualiza `sync_status = 'syncing'` na integração.
5. Chama `get-ads-metrics` internamente com `service_role` key,
   `persist=true`, `update_sync_status=true`, `integration_id`.
6. Se `client_id` não fornecido (modo "Sincronizar Tudo"): busca todas as
   integrações da org via `client_integrations WHERE organization_id=X AND
   account_id IS NOT NULL`, itera chamando `get-ads-metrics` uma por uma.
7. Retorna `{ success, records_upserted, errors[] }`.

**Fluxo backfill (backfill=true, campaign_ids fornecidos):**
1. Para cada `campaign_id` em `campaign_ids`:
   - Busca `created_time` da campanha: `GET /{campaign_id}?fields=created_time&access_token=TOKEN`.
   - Usa `created_time` como `date_from`, hoje como `date_to`.
2. Chama `get-ads-metrics` com esse `time_range` e `persist=true`.
3. Retorna resultado consolidado.

- **Arquivo:** `c:\automacoes\C8 Control\supabase\functions\trigger-ads-sync\index.ts`
- **Verificar:** POST com `organization_id` válido e JWT de serviço retorna `{success:true}`.

---

## FEAT-003 — Frontend

### Item 5: C8AdIntegrationsTab.tsx — Sync refatorado + Backfill
Modificações em `useClientIntegrations.triggerSync` em
`c:\automacoes\CRM\src\hooks\useHubPerformance.ts`:
- Adicionar caminho alternativo: se n8n não configurado OU se chamado com
  `{useEdgeFunction: true}`, chama diretamente a EF `trigger-ads-sync` via
  `fetch` com JWT do usuário atual (`supabase.auth.getSession()`).
- URL: `${import.meta.env.VITE_SUPABASE_URL}/functions/v1/trigger-ads-sync`.
- Preservar o caminho n8n como padrão quando configurado sem `useEdgeFunction`.

Modificações em `C8AdIntegrationsTab.tsx`:
1. **Botão "Sincronizar Tudo"** no topo da aba (antes do seletor de cliente):
   - Chama `trigger-ads-sync` sem `client_id` (todos clientes da org).
   - Estado de loading + toast de resultado.
2. **Tabela de status global** abaixo do botão: usa `useAllClientIntegrations`
   (já existe em `useHubPerformance.ts`) para mostrar por cliente: nome,
   plataforma, status (badge `SyncStatusBadge`), última sync, registros.
3. **Botão "Backfill"** por integração individual (ícone de relógio + tooltip
   "Reprocessar campanhas desde a criação"):
   - Abre um modal simples com lista das campanhas disponíveis (busca via
     `by_campaign` do último resultado de `get-ads-metrics` — ou se não
     disponível, exibe campo de texto para inserir IDs manualmente).
   - Ao confirmar, chama `trigger-ads-sync` com `{backfill:true, campaign_ids, integration_id}`.
4. O botão "Sync" individual de cada integração passa `useEdgeFunction:true`
   para o hook, chamando a nova EF diretamente.

- **Arquivos:**
  - `c:\automacoes\CRM\src\hooks\useHubPerformance.ts`
  - `c:\automacoes\CRM\src\components\c8control\C8AdIntegrationsTab.tsx`
- **Verificar:** `npm run build` (ou `vite build`) sem erros de TypeScript.

### Item 6: PerformancePage.tsx — Preset "Máximo"
Localização: `PublicDashboardHeader.tsx`, componente `PeriodDropdown` (array
`presets`). O `contractStartDate` **não** está disponível nesse componente —
ele vive em `PerformancePage`.

Solução adotada: adicionar o preset no header usando `searchParams` já
presentes; o `from` da opção "Máximo" é buscado a partir da query param
`contract_start` que `PerformancePage` vai gravar em `searchParams` quando
carregar o contrato.

Implementação:
1. Em `PerformancePage.tsx`, ao resolver `contractStartDate` (já existe no
   `useEffect`), gravar `contract_start` nos searchParams:
   ```ts
   setSearchParams(prev => {
     const next = new URLSearchParams(prev);
     next.set('contract_start', format(startOfMonth(parseISO(rawDate)), 'yyyy-MM-dd'));
     return next;
   }, { replace: true });
   ```
2. Em `PublicDashboardHeader.tsx` / `PeriodDropdown`, ler `contract_start` dos
   searchParams. Se disponível, adicionar preset "Máximo" no array:
   ```ts
   const contractStart = searchParams.get('contract_start');
   // …
   if (contractStart) presets.push({
     label: "Máximo",
     from: contractStart,
     to: format(new Date(), 'yyyy-MM-dd'),
   });
   ```
3. `contract_start` nunca sobrescreve `from`/`to` — é apenas uma param auxiliar
   lida pelo header.

- **Arquivos:**
  - `c:\automacoes\CRM\src\pages\public-dashboard\PerformancePage.tsx`
  - `c:\automacoes\CRM\src\pages\public-dashboard\PublicDashboardHeader.tsx`
- **Verificar:** `npm run build` sem erros; ao selecionar "Máximo" a URL
  exibe `from=<data contrato>&to=<hoje>`.

---

## Restrições aplicadas
- Nenhum arquivo em `c:\automacoes\CRM\supabase\migrations\*` foi modificado.
- `c:\automacoes\CRM\src\pages\C8ControlPage.tsx` não modificado.
- EFs usam Deno + imports via esm.sh (padrão do projeto).
- Schema Banco A: migrations em `c:\automacoes\C8 Control\migrations\` (174, 175)
  e em `c:\automacoes\C8 Control\supabase\migrations\` não são necessárias pois
  as tabelas já existem no Banco A com as estruturas corretas (00174 e anteriores
  já criaram a constraint e a RPC `upsert_campaign_data`).
- `bank_b_full_schema.sql`: não alterado — `campaign_data` e `client_integrations`
  são tabelas do Banco A, não do Banco B de cada cliente.
