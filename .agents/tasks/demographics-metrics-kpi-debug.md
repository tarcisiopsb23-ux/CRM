# Debug Report: Dados Demográficos, Cards de Métricas e KPIs

**Data:** 2026-11-13
**Escopo:** CRM (`c:\automacoes\CRM`) + C8 Control (`c:\automacoes\C8 Control`)

---

## Sumário Executivo

**Problema 1 (Demográficos):** Três causas raiz identificadas:
1. Bug crítico em `normalizeGender` — a regex `/male/i` captura `"female"` antes do teste `/female/i`, fazendo todo gênero feminino ser gravado como `"male"`. Resultado: só "Masculino" aparece no gráfico.
2. A RPC `upsert_campaign_demographics_batch` **não existe no banco do CRM (Banco A)** — só está em `c:\automacoes\C8 Control\migrations\176_organic_insights.sql`. Sem ela, nenhum dado demográfico é persistido quando `persist: true`.
3. `hour_of_day` nunca é preenchida pela Edge Function — o heatmap usa fallback por `period_date` e fica igual para todos os horários.

**Problema 2 (Cards zerados):** Os cards de métricas usam a tabela `daily_metrics`, não `campaign_data`. A tabela `daily_metrics` está vazia — o node "Upsert daily_metrics" no workflow n8n provavelmente não está executando. A campanha aparece na tabela porque `campaign_data` está populada, mas os cards derivam totais de `daily_metrics`.

**Problema 3 (KPIs no C8 Control):** O `ClientKPIsTab` com todos os subtabs (Indicadores, Histórico, Metas, Métricas de Conversão, Configurações) já existe e é idêntico em ambos os repos. Está exposto em `ClientsPage.tsx` do C8 Control. As tabelas `client_kpis` e `client_kpi_history` são compartilhadas. O que falta é expor a configuração no portal do cliente final (dashboard público), que atualmente só tem leitura.

---

## Problema 1 — Dados Demográficos Incompletos

### 1.1 CHECK Constraint

**Arquivo:** `c:\automacoes\CRM\migrations\035_campaign_demographics.sql`

```sql
gender CHECK (gender IN ('male','female','unknown'))
device CHECK (device IN ('mobile','desktop','tablet','unknown'))
```

Os valores que a Edge Function tenta gravar (`'male'`, `'female'`, `'unknown'`, `'mobile'`, `'desktop'`, `'tablet'`, `'unknown'`) são todos válidos pelo CHECK. O constraint não é o problema.

### 1.2 Bug em normalizeGender — causa do "só Masculino"

**Arquivo:** `c:\automacoes\C8 Control\supabase\functions\get-ads-demographics\index.ts`, ~linha 71

```typescript
// CÓDIGO ATUAL — BUGADO
function normalizeGender(raw: string): "male" | "female" | "unknown" {
  if (/male/i.test(raw))   return "male";    // "female" contém "male" → retorna "male" ❌
  if (/female/i.test(raw)) return "female";  // nunca alcançado para "female"
  return "unknown";
}
```

Teste: `/male/i.test("female")` → `true` → retorna `"male"` para feminino.

**Correção:**
```typescript
function normalizeGender(raw: string): "male" | "female" | "unknown" {
  if (/female/i.test(raw)) return "female"; // female ANTES de male
  if (/male/i.test(raw))   return "male";
  return "unknown";
}
```

### 1.3 RPC upsert_campaign_demographics_batch ausente no Banco A

Pesquisa executada:
- `c:\automacoes\CRM\migrations\*.sql` — zero ocorrências de `upsert_campaign_demographics`
- `c:\automacoes\CRM\supabase\migrations\*.sql` — zero ocorrências

A RPC existe apenas em `c:\automacoes\C8 Control\migrations\176_organic_insights.sql`.

A Edge Function `get-ads-demographics` chama:
```typescript
await (admin.rpc as any)("upsert_campaign_demographics_batch", { p_records: rows })
```

Se a RPC não existe no banco, o `admin.rpc(...)` retorna erro → o bloco `results.push({ persisted: { error: upsertErr.message } })` registra o erro, mas o payload de resposta ao chamador não deixa claro que nada foi gravado (os 35 registros que aparecem no log são do dry-run ou de uma chamada anterior).

**Fix:** Criar migration no CRM copiando a função de `176_organic_insights.sql`:
```
c:\automacoes\CRM\supabase\migrations\00NNN_upsert_campaign_demographics_batch.sql
```

### 1.4 Dispositivos — "Outro" para tudo

No breakdown `device_platform,country,region`, a Meta retorna valores como `"mobile_web"`, `"mobile_app"`, `"desktop"`, `"ipad"`, `"connected_tv"`. A `normalizeDevice` captura `mobile` e `desktop` corretamente, mas `"ipad"` → `"unknown"` (Outro). Se a conta em questão tem predominância de `"ipad"` ou `"connected_tv"`, o gráfico mostrará só "Outro".

Também: as linhas do breakdown `age,gender` gravam `device: "unknown"` explicitamente (esse breakdown não tem informação de dispositivo), então somam ao "Outro" mesmo que o dispositivo real seja mobile.

### 1.5 Localidade — sem dados

No breakdown `device_platform,country,region`:
```typescript
country: r.country ?? null,  // Meta retorna código ISO 2: "BR"
state:   r.region  ?? null,  // Meta retorna nome: "São Paulo"
city:    null,               // nunca preenchido
```

O `useCampaignDemographics` em `byLocation` só acumula se `r.city || r.state`. Como `city` é sempre `null`, depende de `state`. Se a RPC estiver ausente, nenhum dado é gravado. Quando os dados forem gravados, deveriam aparecer.

### 1.6 Heatmap — igual para todos os horários

**Arquivo:** `c:\automacoes\CRM\src\hooks\useCampaignDemographics.ts`

```typescript
const hasHourData = rows.some(r => r.hour_of_day !== null);
// hasHourData = false sempre, pois a Edge Function nunca grava hour_of_day
```

A Edge Function nunca preenche `hour_of_day` nem `day_of_week`. A migration `040_campaign_demographics_heatmap.sql` adicionou as colunas mas nenhuma função de coleta as usa.

Resultado: fallback distribui cliques proporcionalmente por horas comerciais 8-20 de cada `period_date`. Se o cliente tem poucos dias distintos de dados, o heatmap parece repetitivo.

**Fix parcial sem API de horas:** Preencher `day_of_week` na Edge Function a partir de `r.date_start`:
```typescript
const dow = new Date(r.date_start + "T00:00:00").getDay(); // 0=Dom
```

---

## Problema 2 — Cards de Métricas Zerados

### 2.1 Fonte dos cards

**Arquivo:** `c:\automacoes\CRM\src\components\clients\ClientPerformanceTab.tsx`, ~linha 230

```typescript
const { campaignDataQuery, dailyMetricsQuery } = useClientReports(organizationId, clientId, dateRange);
const dailyMetrics = (dailyMetricsQuery.data ?? []) as any[];

const totals = useMemo(() => dailyMetrics.reduce((acc, curr) => ({
  spend:       acc.spend       + (curr.total_spend  || 0),
  leads:       acc.leads       + (curr.total_leads  || 0),
  sales:       acc.sales       + (curr.total_sales  || 0),
  revenue:     acc.revenue     + (curr.total_revenue || curr.revenue || 0),
  impressions: acc.impressions + (curr.total_impressions || curr.impressions || 0),
  clicks:      acc.clicks      + (curr.total_clicks  || curr.clicks  || 0),
}), { spend: 0, leads: 0, sales: 0, revenue: 0, impressions: 0, clicks: 0 }), [dailyMetrics]);
```

Os cards (Investimento, Leads, Vendas, Conversão, Faturamento, ROAS) vêm todos de `totals`, que depende de `dailyMetrics` (`daily_metrics`). A tabela `campaign_data` é usada apenas para a tabela de campanhas e o funil.

### 2.2 Por que daily_metrics está vazia

**Arquivo:** `c:\automacoes\CRM\docs\n8n_workflows\n8n_workflow_marketing.json`

O n8n workflow de Marketing tem um node chamado **"Upsert daily_metrics"** separado do node de `campaign_data`. Esses dois nodes são independentes no workflow. Se o node "Upsert daily_metrics" não foi conectado corretamente ou está falhando, `daily_metrics` permanece vazia.

O payload que o usuário mostrou:
```json
{ "total_records_persisted": 2, "failed": 0, "errors": [] }
```
Indica que `campaign_data` recebeu 2 registros. O payload de `daily_metrics` não aparece — confirma que o node de daily_metrics não está executando ou está gerando 0 registros.

### 2.3 Período e filtros

O seletor padrão é "Mês atual" → `startOfMonth(now())` a `today`. Datas `2026-11-10` e `2026-11-11` estão dentro de novembro/2026. O filtro está correto.

**Arquivo:** `c:\automacoes\CRM\src\hooks\useHubPerformance.ts`, `useClientReports`:
- Usa `client_id` passado diretamente de `viewing.id` (UUID da tabela `clients`)
- Filtra também por `organization_id` quando disponível
- `ClientPerformanceTab` chama sem `usePublicRpc: true` → query direta autenticada (correto para contexto de agência)

### 2.4 Fallback recomendado

Enquanto `daily_metrics` não for populada, os cards podem derivar totais de `campaignDataQuery.data`:

```typescript
const totals = useMemo(() => {
  if (dailyMetrics.length > 0) {
    return dailyMetrics.reduce(...);
  }
  // fallback: agrega de campaign_data
  return (campaignDataQuery.data ?? []).reduce((acc, curr: any) => ({
    spend:       acc.spend       + (curr.spend       || 0),
    leads:       acc.leads       + (curr.leads       || 0),
    sales:       acc.sales       + (curr.sales       || 0),
    revenue:     acc.revenue     + (curr.revenue     || 0),
    impressions: acc.impressions + (curr.impressions || 0),
    clicks:      acc.clicks      + (curr.clicks      || 0),
  }), { spend: 0, leads: 0, sales: 0, revenue: 0, impressions: 0, clicks: 0 });
}, [dailyMetrics, campaignDataQuery.data]);
```

---

## Problema 3 — Configuração de KPIs no C8 Control

### 3.1 Componente já existe

**Arquivo:** `c:\automacoes\C8 Control\src\components\clients\ClientKPIsTab.tsx` (idêntico ao CRM)

Subtabs implementados:
- `KPIActiveMonitoring` → "Indicadores"
- `KPIPreviousHistory` → "Histórico Anterior"
- `KPIGoals` → "Metas"
- `ConversionMetrics` → "Métricas de Conversão"
- `KPIConfigs` → "Configurações" (criar, editar, remover KPIs; configurar unidade e meta; drag-and-drop para reordenar)

### 3.2 Onde está exposto

**Arquivo:** `c:\automacoes\C8 Control\src\pages\ClientsPage.tsx`, linha 2031:
```typescript
<TabsContent value="kpis">
  <ClientKPIsTab organizationId={organizationId} clientId={viewing.id} clientName={...} />
</TabsContent>
```

A funcionalidade de configuração de KPIs pela agência já existe no C8 Control. O mesmo código está no CRM.

### 3.3 Tabelas compartilhadas

As tabelas `client_kpis` e `client_kpi_history` são as mesmas — há uma única instância no banco da agência. O CRM (Maestr.IA) e o C8 Control leem e escrevem nas mesmas tabelas. Não há divergência.

**Hook:** `c:\automacoes\CRM\src\hooks\useClientKPIs.ts` e `c:\automacoes\C8 Control\src\hooks\useClientKPIs.ts` — idênticos.

### 3.4 RLS das tabelas de KPI

| Migration | Política | Escopo |
|---|---|---|
| `00056_client_kpis_and_history.sql` | `client_kpis_all` | FOR ALL TO authenticated WHERE org = user's org |
| `00060_client_kpis_public_read.sql` | `client_kpis_public_read` | FOR SELECT TO anon (public dashboard) |
| `20260406000003_kpi_rls.sql` | `anon_all_client_kpis` | FOR ALL TO anon (escrita via anon key) |

O CRM (JWT autenticado da agência) acessa via `client_kpis_all`. O dashboard público (anon) acessa via `anon_all_client_kpis` (leitura + escrita) e `client_kpis_public_read` (leitura). Não há bloqueio de acesso.

### 3.5 O que falta para o cliente configurar

O **portal do cliente final** (`/public/dashboard/:slug`) tem apenas visualização de KPIs. Para que o cliente possa configurar KPIs no C8 Control (seu próprio portal), seria necessário:

1. **Autenticação do cliente** no portal do C8 Control (atualmente é só slug público, sem sessão de escrita protegida por senha)
2. **Componentes de configuração** (`KPIConfigs`, `KPIGoals`) no dashboard do cliente

Isso é trabalho novo — não existe ainda.

---

## Itens de Fix Priorizados

| # | Prioridade | Problema | O que fazer | Arquivo |
|---|---|---|---|---|
| 1 | 🔴 CRÍTICO | P1 | Corrigir ordem das regexes em `normalizeGender` (female antes de male) | `c:\automacoes\C8 Control\supabase\functions\get-ads-demographics\index.ts` |
| 2 | 🔴 CRÍTICO | P1 | Criar migration para `upsert_campaign_demographics_batch` no Banco A (CRM) | Novo: `c:\automacoes\CRM\supabase\migrations\00NNN_upsert_campaign_demographics_batch.sql` |
| 3 | 🟠 ALTO | P2 | Verificar/corrigir node "Upsert daily_metrics" no workflow n8n de Ads | n8n workflow de Marketing |
| 4 | 🟠 ALTO | P2 | Adicionar fallback: derivar `totals` de `campaignDataQuery` quando `daily_metrics` vazia | `ClientPerformanceTab.tsx` (CRM e C8 Control) |
| 5 | 🟡 MÉDIO | P1 | Preencher `day_of_week` derivado de `date_start` na Edge Function | `get-ads-demographics/index.ts` |
| 6 | 🟡 MÉDIO | P1 | Adicionar `"ipad"` ao mapeamento de tablet em `normalizeDevice` | `get-ads-demographics/index.ts` |
| 7 | 🟢 BAIXO | P3 | Confirmar visibilidade da aba KPIs no C8 Control (verificar permissão de módulo) | `c:\automacoes\C8 Control\src\pages\ClientsPage.tsx` |
| 8 | 🟢 BAIXO | P3 | Planejar autenticação + telas de configuração de KPI no portal do cliente final | Novo desenvolvimento |
