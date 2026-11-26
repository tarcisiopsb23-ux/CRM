# Investigação: "Top Campanhas do Período" exibindo Clicks em vez de Leads/Conversas

## Resposta direta

**O campo `mainResult` (coluna "Resultado") exibe `clicks` porque o campo `objective_metric_value` está chegando como `0` para campanhas do tipo `OUTCOME_LEADS` neste cliente.** O código está correto conceitualmente, mas há um bug na lógica de fallback: quando `objective_metric_value === 0`, mesmo que `objective_metric_label` exista (ex.: `"Leads"`), o código declara `hasRealMetric = false` e cai no fallback `c.leads > 0 ? c.leads : c.clicks`. Como `c.leads` também está `0` nos dados atuais do cliente (confirmado pela tabela de dados fornecida pelo usuário), o fallback final resulta em `c.clicks`.

O Funil de Conversão usa `totals.leads`, que agrega `leads` via `daily_metrics` (campo `total_leads`), uma rota diferente de dados. Se `daily_metrics.total_leads > 0`, o funil mostra leads. Mas as campanhas individuais dependem exclusivamente de `campaign_data.objective_metric_value > 0 OR campaign_data.leads > 0`.

---

## Evidências por arquivo

### 1. Lógica de `mainResult` / `resultLabel` (três componentes, código idêntico)

**Arquivos:** 
- `src/components/clients/ClientPerformanceTab.tsx` (linha ~79)
- `src/pages/PublicDashboardPage.tsx` (linha ~79)
- `src/pages/public-dashboard/PerformancePage.tsx` (linha ~61)

Código (igual nos três):
```ts
const hasRealMetric = c.objective_metric_label && c.objective_metric_value > 0;
const resultLabel = hasRealMetric
  ? c.objective_metric_label
  : c.sales > 0 ? "Vendas" : c.leads > 0 ? "Leads" : "Cliques";
const mainResult = hasRealMetric
  ? c.objective_metric_value
  : c.sales > 0 ? c.sales : c.leads > 0 ? c.leads : c.clicks;
const cpr = c.spend > 0 && mainResult > 0 ? c.spend / mainResult : 0;
```

**Problema:** A condição `c.objective_metric_value > 0` falha quando o n8n grava `objective_metric_value = 0` (ou NULL). Isso acontece para campanhas `OUTCOME_LEADS` cujo `getObjectiveMetric()` não encontra `action_type === 'lead'` nas `actions[]` (retornando `null` ou `0`), conforme a tabela do usuário:

```
| [LEADS][USUCAPIÃO][CBO][WPP] | OUTCOME_LEADS | leads | 0 | 0 | 0 | 3.44 |
```

Aqui `objective_metric_value = 0` e `leads = 0` (campo separado). O único valor não-zero é `clicks`, então o fallback resolve para `c.clicks`.

---

### 2. Hook de dados: `useClientReports` 
**Arquivo:** `src/hooks/useHubPerformance.ts`

O hook faz `SELECT *` na tabela `campaign_data`. Todos os campos (`objective_metric_label`, `objective_metric_value`, `leads`, `clicks`) são retornados. Não há filtro nem transformação. O problema não está no hook.

**Tipo declarado (`src/types/hub_performance.ts`):**
```ts
interface CampaignData {
  objective?: string | null;
  objective_metric_label?: string | null;
  objective_metric_value?: number | null;  // presente no tipo
  leads?: number;
  clicks?: number;
  // ...
}
```

---

### 3. Funil de Conversão — por que funciona corretamente

**Arquivo:** `src/components/clients/ClientPerformanceTab.tsx` (linha ~248)

O funil usa `totals.leads`, que é calculado assim:
```ts
const totals = useMemo(() => {
  const source = dailyMetrics.length > 0 ? dailyMetrics : null;
  if (source) {
    return source.reduce((acc, curr) => ({
      leads: acc.leads + (curr.total_leads || 0),
      // ...
    }), { leads: 0, ... });
  }
  // fallback: agrega de campaign_data diretamente
  return campaignDataQuery.data.reduce((acc, curr) => ({
    leads: acc.leads + (curr.leads || 0),
    // ...
  }), { leads: 0, ... });
});
```

O funil usa `daily_metrics.total_leads`, que pode ter sido preenchido por uma rota diferente do n8n, e por isso mostra um número de leads quando o `campaign_data.leads` está zerado. É uma fonte de dados diferente.

---

### 4. n8n Workflow — como `objective_metric_value` e `leads` são calculados

**Arquivo:** `docs/n8n_workflows/n8n_workflow_marketing.json` (node "Normalizar Meta1")

```js
function getObjectiveMetric(objective, actions, row) {
  // ...
  const relevantTypes = OBJECTIVE_ACTION_MAP[objective] || [];
  for (const type of relevantTypes) {
    const found = actions.find(a => a.action_type === type);
    if (found) return parseInt(found.value || 0);
  }
  return null;  // retorna null se não encontrar
}

// Para OUTCOME_LEADS:
// OBJECTIVE_ACTION_MAP.OUTCOME_LEADS = ['lead', 'leadgen_grouped']
// OBJECTIVE_METRIC_LABEL.OUTCOME_LEADS = 'Leads'

return {
  // ...
  objective_metric_value: objectiveMetricValue,  // null/0 se não achar 'lead' em actions[]
  objective_metric_label: objectiveMetricLabel,  // 'Leads' (string presente mesmo quando value=0)
  leads: parseInt(actions.find(a => a.action_type === 'lead')?.value || 0),
  // ^^^ também 0 se não achar action_type 'lead'
};
```

**Raiz do problema no n8n:** Para campanhas `OUTCOME_LEADS` com objetivo de "conversas iniciadas" (WhatsApp), o `action_type` relevante é `onsite_conversion.messaging_conversation_started_7d`, não `'lead'`. O mapa `OBJECTIVE_ACTION_MAP.OUTCOME_LEADS` só inclui `['lead', 'leadgen_grouped']`, portanto campanhas configuradas para contar "conversas iniciadas" retornam `objective_metric_value = 0` e `leads = 0`.

O workflow tem `MESSAGES: ['onsite_conversion.messaging_conversation_started_7d']` no mapa mas este objetivo (`MESSAGES`) não é o objetivo da campanha — a campanha é `OUTCOME_LEADS` com métrica de conversação. Ou seja, o mapeamento está incompleto para campanhas de leads via WhatsApp.

---

### 5. Schema da tabela `campaign_data`

**Criação inicial:** `supabase/migrations/00050_hub_performance_schema.sql`
- Campos originais: `spend, clicks, impressions, leads, sales`
- **Sem** `objective_metric_label` ou `objective_metric_value`

**Migration que adicionou os campos:** `supabase/migrations/00172_add_campaign_objective_metrics.sql`
```sql
ALTER TABLE public.campaign_data
  ADD COLUMN IF NOT EXISTS objective_metric_label TEXT,
  ADD COLUMN IF NOT EXISTS objective_metric_value INTEGER DEFAULT 0;
```

Registros gravados **antes** desta migration têm `objective_metric_value = 0` (default). A RPC de upsert atual (`upsert_campaign_data_batch` em `migrations/175_upsert_campaign_data_batch.sql`) grava o campo corretamente, mas só para novos registros pós-migration.

---

## Diagnóstico: Por que o campo `leads` também está 0

Conforme tabela de dados fornecida pelo usuário:

```
| campaign_name                | objective     | objective_metric_label | objective_metric_value | clicks | leads | spend |
| [LEADS][USUCAPIÃO][CBO][WPP] | OUTCOME_LEADS | leads                  | 0                      | 0–21   | 0     | 3-25  |
```

O campo `leads` (coluna separada) também está 0. Isso confirma que o n8n está buscando `action_type === 'lead'` mas esta campanha registra conversões como `onsite_conversion.messaging_conversation_started_7d` (conversa iniciada no WhatsApp), que o n8n não mapeia para `leads`.

---

## Respostas às perguntas da investigação

### 1. Qual campo está sendo usado como "Resultado"?

**`c.clicks`** — porque o fallback da lógica `hasRealMetric` falha (tanto `objective_metric_value` quanto `leads` estão zerados).

### 2. A RPC/query inclui `leads`, `objective_metric_value` e `objective_metric_label`?

**Sim**, todos os três campos existem na tabela e são retornados pelo `SELECT *`. O problema é que todos chegam como `0` ou `null` para campanhas de leads via WhatsApp.

### 3. O Funil de Conversão usa uma RPC diferente?

**Sim**, fonte diferente. O funil usa `daily_metrics.total_leads`, enquanto o Top Campanhas usa `campaign_data.objective_metric_value` e `campaign_data.leads`. Se `daily_metrics.total_leads > 0` mas `campaign_data.leads = 0`, o funil mostra leads e o Top Campanhas mostra clicks.

### 4. Qual é a correção mínima?

Há dois níveis de correção:

---

## Recomendações de correção

### Correção A — Frontend (mínima, imediata, sem re-sync)

**Alterar a lógica `hasRealMetric` para incluir `leads` como resultado principal quando o objetivo for de leads:**

Nos três arquivos (`ClientPerformanceTab.tsx`, `PublicDashboardPage.tsx`, `PerformancePage.tsx`), alterar:

```ts
// ANTES
const hasRealMetric = c.objective_metric_label && c.objective_metric_value > 0;
const mainResult = hasRealMetric
  ? c.objective_metric_value
  : c.sales > 0 ? c.sales : c.leads > 0 ? c.leads : c.clicks;
const resultLabel = hasRealMetric
  ? c.objective_metric_label
  : c.sales > 0 ? "Vendas" : c.leads > 0 ? "Leads" : "Cliques";
```

```ts
// DEPOIS — prioriza leads quando objective_metric_value=0 mas leads>0
const hasRealMetric = c.objective_metric_label && c.objective_metric_value > 0;
const mainResult = hasRealMetric
  ? c.objective_metric_value
  : c.leads > 0 ? c.leads          // ← subiu leads acima de sales no fallback
  : c.sales > 0 ? c.sales
  : c.clicks;
const resultLabel = hasRealMetric
  ? c.objective_metric_label
  : c.leads > 0 ? (c.objective_metric_label ?? "Leads")  // usa label da métrica se disponível
  : c.sales > 0 ? "Vendas"
  : "Cliques";
```

Isso usa `c.leads` sempre que disponível, independente de `objective_metric_value`. Mas **não resolve** o caso atual porque `leads = 0` nos dados existentes.

### Correção B — n8n Workflow (resolve a raiz)

No node "Normalizar Meta1" do workflow `n8n_workflow_marketing.json`, adicionar `onsite_conversion.messaging_conversation_started_7d` ao mapeamento de `OUTCOME_LEADS`:

```js
const OBJECTIVE_ACTION_MAP = {
  // ...
  OUTCOME_LEADS: [
    'lead',
    'leadgen_grouped',
    'onsite_conversion.messaging_conversation_started_7d',  // ← adicionar
  ],
  // ...
};
```

E no campo `leads`:
```js
leads: parseInt(
  actions.find(a =>
    a.action_type === 'lead' ||
    a.action_type === 'leadgen_grouped' ||
    a.action_type === 'onsite_conversion.messaging_conversation_started_7d'
  )?.value || 0
),
```

Após essa mudança, re-sync para o período atual preencherá `leads` e `objective_metric_value` com os valores corretos de conversas iniciadas.

### Correção C — Combinada (recomendada)

1. **Corrigir o n8n** (Correção B) para que novos syncs gravem o valor correto.
2. **Atualizar o frontend** (Correção A adaptada) para que o label da métrica seja exibido mesmo quando `objective_metric_value > 0`:
   ```ts
   // Usa label do objetivo quando disponível, mesmo no fallback para leads
   const resultLabel = hasRealMetric
     ? c.objective_metric_label
     : c.leads > 0 ? (c.objective_metric_label ?? "Leads")
     : c.sales > 0 ? "Vendas"
     : "Cliques";
   ```
3. **Re-disparar o sync** para o período corrente para corrigir os dados históricos recentes.

---

## Arquivos afetados pela correção

| Arquivo | Mudança |
|---|---|
| `docs/n8n_workflows/n8n_workflow_marketing.json` | Adicionar `messaging_conversation_started_7d` ao `OBJECTIVE_ACTION_MAP.OUTCOME_LEADS` e ao cálculo de `leads` |
| `src/components/clients/ClientPerformanceTab.tsx` | Alterar lógica de `mainResult`/`resultLabel` na função `aggregateCampaigns` |
| `src/pages/PublicDashboardPage.tsx` | Idem — mesma função `aggregateCampaigns` |
| `src/pages/public-dashboard/PerformancePage.tsx` | Idem — mesma função `aggregateCampaigns` |
