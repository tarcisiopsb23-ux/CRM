# Audit: tabelas de Ads, dados demográficos e insights orgânicos

Investigação read-only do projeto CRM + C8 Control. Mapeia as colunas existentes nas tabelas de performance/anúncios, o que as edge functions já persistem, o que o frontend consome e os gaps. Não implementa nada — só recomenda.

---

## Resumo (respostas diretas às 7 perguntas)

1. **Colunas exatas de `campaign_data`** — ver seção "Evidência 1". Resumo: 18 colunas após todas as ALTER. Base (migration 00050) + `revenue` (00168) + `objective`, `reach` (00171) + `campaign_id`, `objective_metric_label`, `objective_metric_value` (00172) + `tenant_id` (20260501000000). Constraint UNIQUE final: `(client_id, platform, date, campaign_id)` (00174).

2. **Existe `campaign_demographics`?** — Sim. Criada em `migrations/035_campaign_demographics.sql` (Banco A / agência) e estendida com `hour_of_day`/`day_of_week` em `migrations/040_campaign_demographics_heatmap.sql`. 19 colunas. **Nenhuma edge function escreve nela.**

3. **Existe tabela de insights orgânicos (FB Page / Instagram)?** — **Não.** Nenhuma tabela `page_insights`, `instagram_insights`, `organic_insights` ou equivalente existe em qualquer migration dos dois repositórios. Nenhum hook, nenhuma function.

4. **`get-ads-metrics` cobre todos os campos de `campaign_data`?** — **Não.** Persiste `client_id, organization_id, date, platform, campaign_id, campaign_name, spend, clicks, impressions, reach, leads, sales, revenue`. **Faltam: `objective`, `objective_metric_label`, `objective_metric_value`** (ficam sempre NULL).

5. **`get-google-ads-metrics` cobre todos os campos?** — **Não.** Persiste os mesmos campos que o da Meta (com `reach=0` e `leads=0` sempre). Faltam os mesmos 3 campos de objetivo. `reach` e `leads` nunca são preenchidos no Google.

6. **Frontend consome `campaign_demographics`?** — Sim, via hook `useCampaignDemographics` (`src/hooks/useCampaignDemographics.ts`), queryKey `["campaign_demographics", ...]`. Lê direto da tabela no Banco A e agrega por idade, gênero, dispositivo, plataforma, local e heatmap hora×dia. Existe em ambos CRM e C8 Control.

7. **Há tabela de insights orgânicos consumida pelo frontend?** — **Não.** Nenhuma tabela, nenhum hook. Bloco inteiro ausente.

---

## Evidência 1 — Colunas de `campaign_data`

Origem das colunas (todas em `c:\automacoes\CRM\supabase\migrations\` e espelhadas em `c:\automacoes\C8 Control\supabase\migrations\`):

| Coluna | Tipo | Origem |
|---|---|---|
| `id` | UUID PK | 00050 |
| `client_id` | UUID NOT NULL | 00050 |
| `organization_id` | UUID NOT NULL | 00050 |
| `date` | DATE NOT NULL | 00050 |
| `platform` | TEXT NOT NULL | 00050 |
| `campaign_name` | TEXT (nullable) | 00050 |
| `spend` | NUMERIC DEFAULT 0 | 00050 |
| `clicks` | INTEGER DEFAULT 0 | 00050 |
| `impressions` | INTEGER DEFAULT 0 | 00050 |
| `leads` | INTEGER DEFAULT 0 | 00050 |
| `sales` | INTEGER DEFAULT 0 | 00050 |
| `created_at` | TIMESTAMPTZ NOT NULL | 00050 |
| `revenue` | NUMERIC DEFAULT 0 | 00168 |
| `objective` | TEXT | 00171 |
| `reach` | INTEGER DEFAULT 0 | 00171 |
| `campaign_id` | TEXT | 00172 |
| `objective_metric_label` | TEXT | 00172 |
| `objective_metric_value` | INTEGER DEFAULT 0 | 00172 |
| `tenant_id` | UUID | 20260501000000 |

Constraint / índices relevantes:
- `campaign_data_unique_campaign_id UNIQUE (client_id, platform, date, campaign_id)` — migration 00174 (regular, não parcial; substitui as tentativas parciais de 00169/00173). 00174 ainda back-fill `campaign_id = campaign_name` quando NULL.
- `idx_campaign_data_client_id_date` (00050), `idx_campaign_data_org_client_date`, `idx_campaign_data_platform_date` (00133).

Observação: `campaign_data` **não tem `updated_at`**. A migração base só criou `created_at`.

`daily_metrics` (tabela irmã, p/ contexto): colunas em 00050 + `total_impressions`, `total_clicks`, `total_revenue` adicionadas em 00052 e reafirmadas em 00133; `tenant_id` em 20260501000000. RPC `upsert_daily_metrics` em 00170 trata todas.

---

## Evidência 2 — Colunas de `campaign_demographics`

`c:\automacoes\CRM\migrations\035_campaign_demographics.sql` + `040_campaign_demographics_heatmap.sql` (Banco A — note o path `migrations/`, não `supabase/migrations/`):

| Coluna | Tipo / Constraint | Origem |
|---|---|---|
| `id` | UUID PK | 035 |
| `organization_id` | UUID NOT NULL FK | 035 |
| `client_id` | UUID NOT NULL FK | 035 |
| `period_date` | DATE NOT NULL | 035 |
| `platform` | TEXT NOT NULL CHECK IN ('meta','google','tiktok','other') | 035 |
| `campaign_id` | TEXT (nullable) | 035 |
| `campaign_name` | TEXT (nullable) | 035 |
| `age_range` | TEXT | 035 |
| `gender` | TEXT CHECK IN ('male','female','unknown') | 035 |
| `device` | TEXT CHECK IN ('mobile','desktop','tablet','unknown') | 035 |
| `country` | TEXT | 035 |
| `state` | TEXT | 035 |
| `city` | TEXT | 035 |
| `impressions` | BIGINT DEFAULT 0 | 035 |
| `clicks` | BIGINT DEFAULT 0 | 035 |
| `spend` | NUMERIC(12,2) DEFAULT 0 | 035 |
| `conversions` | BIGINT DEFAULT 0 | 035 |
| `created_at` | TIMESTAMPTZ | 035 |
| `updated_at` | TIMESTAMPTZ | 035 |
| `hour_of_day` | SMALLINT CHECK 0–23 | 040 |
| `day_of_week` | SMALLINT CHECK 0–6 (0=Dom) | 040 |

- UNIQUE original (035): `(organization_id, client_id, period_date, platform, campaign_id, age_range, gender, device, city)`. A 040 declara intenção de recriar incluindo hora, mas o bloco `DO $$` é um **no-op** (só `NULL` dentro do `IF`) — a constraint original continua valendo. Logo, ao inserir segmentos com `hour_of_day` diferentes mas mesmo resto, a segunda inserção viola a UNIQUE. **Isso é um bug latente** se a nova function de demográficos gravar granularidade por hora.
- RLS: `org_read_demographics` (SELECT authenticated) + `org_write_demographics` (ALL authenticated). Sem leitura pública/anon (diferente de campaign_data, que tem política pública por slug).

---

## Evidência 3 — Insights orgânicos: ausência total

Grep por `page_insights|instagram_insights|organic_insights|organic|page_followers|page_fan|instagram_followers|engagement_rate|story_insights` em migrations e functions: **nenhuma tabela/coluna/function** de insights orgânicos. Os únicos hits de "instagram" são das functions de mensageria (`send-message`, `get-meta-profile`, `meta-webhook-client`) — nada de métricas orgânicas. O `ga4-metrics` busca sessões/usuários do Google Analytics 4, não orgânico social.

`meta_connections` (lida por `get-ads-metrics`) já tem `facebook_page_id` e `instagram_account_id` (vistos em `send-message/index.ts`), então o token Page/IG para insights orgânicos já é resolúvel via `meta-credential-provider` — a base existe, falta a tabela + function.

---

## Evidência 4 — Cobertura do `get-ads-metrics` (Meta)

`c:\automacoes\C8 Control\supabase\functions\get-ads-metrics\index.ts`. Persistência só acontece quando `persist=true && client_id` (nó "Por campanha × dia"). Os campos montados no `CampaignDayRow` que vão ao banco:

`client_id, organization_id, date, platform("meta"), campaign_id, campaign_name, spend, clicks, impressions, reach, leads, sales, revenue`

Fontes Graph API (v19.0):
- Totais: `fields=spend,impressions,clicks,ctr,cpc,cpm,reach,actions,action_values`
- Por campanha: `fields=campaign_id,campaign_name,spend,impressions,clicks,actions,action_values` (`level=campaign`)
- Por dia: `fields=spend,impressions,clicks,actions` (`time_increment=1`)
- Por campanha × dia (persistência): `fields=campaign_id,campaign_name,spend,impressions,clicks,reach,actions,action_values` (`level=campaign`, `time_increment=1`)

`leads` = `getAction(actions,'lead') + getAction(actions,'onsite_conversion.lead_grouped')`. `sales` = `purchase`. `revenue` = `action_values.purchase`.

**Não busca `objective`** (a Graph API expõe `objective`/`buying_effective_objective` no nó campaign, mas a function não pede). Logo `objective`, `objective_metric_label`, `objective_metric_value` ficam NULL.

Suporta: `action=list_campaigns`, `mode=sync|backfill`, `campaign_ids[]` (filtering por `campaign.id`), filtro por `client_id`. Resolve token via `meta-credential-provider`. Lê conexões de `meta_connections` (NÃO de `client_integrations`).

---

## Evidência 5 — Cobertura do `get-google-ads-metrics`

`c:\automacoes\C8 Control\supabase\functions\get-google-ads-metrics\index.ts`. Persistência (quando `persist`):

`client_id, organization_id, date, platform("google"), campaign_id, campaign_name, spend, clicks, impressions, reach(=0), leads(=0), sales=conversions, revenue=conversionsValue`

GAQL usado:
- Totais: `metrics.cost_micros, impressions, clicks, ctr, average_cpc, conversions, conversions_value FROM customer`
- Por campanha: `campaign.id, campaign.name, metrics.* FROM campaign ORDER BY cost_micros DESC LIMIT 20`
- Por campanha × dia (persistência): `campaign.id, campaign.name, segments.date, metrics.* FROM campaign ORDER BY segments.date LIMIT 500`

`spend` = `costMicros / 1_000_000`. **`reach` sempre 0** (comentário no código: "Google Ads não tem reach equivalente" — parcialmente incorreto; `metrics.reach` existe p/ alguns tipos de campanha, mas não é universal). **`leads` sempre 0** ("Google Ads não separa leads de conversions neste query"). Não busca `objective` (Google tem `campaign.advertising_channel_type` e `campaign.campaign_goal_*`).

Lê integrações de `client_integrations` onde `platform IN ('google','google_ads')`, faz refresh do token OAuth via `oauth2.googleapis.com/token`.

---

## Evidência 6 — Divergência das RPCs de upsert (importante)

As duas functions chamam **`upsert_campaign_data_batch(p_records JSONB)`**, definida em `c:\automacoes\C8 Control\migrations\175_upsert_campaign_data_batch.sql` — NÃO a `upsert_campaign_data(jsonb)` do CRM (`supabase/migrations/00170/00171/00172/00174`).

Diferenças críticas entre a `175` (batch, em uso) e a `00174` (CRM, mais completa):

| Campo | `upsert_campaign_data` (00174, CRM) | `upsert_campaign_data_batch` (175, C8 Control, **em uso**) |
|---|---|---|
| `objective` | INSERT + `COALESCE` no update | INSERT (mas function não envia) **; não atualiza no ON CONFLICT** |
| `objective_metric_label` | INSERT + `COALESCE` no update | **Não consta no INSERT nem no UPDATE** |
| `objective_metric_value` | INSERT + overwrite no update | **Não consta no INSERT nem no UPDATE** |
| `tenant_id` | não tratado | não tratado |
| Retorna | `void` | `JSONB {inserted,updated,total}` |

Conclusão: mesmo que as functions passassem `objective*`, a RPC batch **descartaria** `objective_metric_label` e `objective_metric_value`, e nunca atualizaria `objective` em registros existentes. Qualquer ajuste nas functions precisa **também ajustar a RPC `175`** (ou unificar as duas). O `ON CONFLICT (client_id, date, platform, campaign_id)` da 175 é compatível com a constraint `campaign_data_unique_campaign_id` da 00174 (mesmo conjunto de colunas).

---

## Evidência 7 — Functions legacy vs atuais ("igual era feito antes")

- `meta-ads-metrics` (legacy, em ambos os repos): busca **exatamente os mesmos fields** que `get-ads-metrics` (spend, impressions, clicks, ctr, cpc, cpm, reach, actions, action_values). **Também não busca `objective`.** Logo o objetivo **nunca** foi buscado "antes" — as colunas de objetivo foram adicionadas à tabela (00171/00172) sem nenhuma function alimentando.
- `gads-metrics` (legacy): mesma forma que `get-google-ads-metrics`. Também sem objetivo.
- `ga4-metrics`: Google Analytics 4 (sessions, totalUsers, newUsers, screenPageViews, bounceRate, avgSessionDuration, conversions). Tabela distinta, não toca `campaign_data`.
- `trigger-ads-sync`: apenas orquestra chamadas a `get-ads-metrics` (passa `organization_id, client_id, campaign_ids, date_from/to, action`). Não busca métricas.

Portanto: FB e Instagram Ads vêm da **mesma** function `get-ads-metrics` (Meta Insights cobre contas de anúncio que rodam em FB e IG — não há function separada por rede social). Demográficos de campanha e insights orgânicos **não são cobertos** por nenhuma function existente.

---

## Evidência 8 — Consumo no frontend

- `campaign_data`: `useHubPerformance.ts` → `useClientReports()` (queryKey `campaign_data`), com fallback a RPC pública `get_campaign_data_public` (SECURITY DEFINER, migration 00176) no dashboard externo. Tipo `CampaignData` em `src/types/hub_performance.ts` **já inclui** `objective`, `objective_metric_label`, `objective_metric_value` — o tipo prevê campos que nunca chegam preenchidos.
- `campaign_demographics`: `useCampaignDemographics.ts` (queryKey `campaign_demographics`). Lê `period_date,platform,age_range,gender,device,state,city,hour_of_day,day_of_week,impressions,clicks,spend,conversions`. Agrega em `byAge/byGender/byDevice/byPlatform/byLocation/heatmap`. Presente nos dois repos. **A tabela existe, o hook existe, mas nada popula a tabela** — atualmente lê vazia (ou só o que eventualmente um workflow externo escreveu).
- `daily_metrics`: `useClientReports()` (queryKey `daily_metrics`) + RPC pública `get_daily_metrics_public`.
- **Insights orgânicos: nada consome.**

---

## Gaps e recomendações (não implementar — só orientar o próximo passo)

### Gap A — Objetivo da campanha nunca é preenchido (ads)
`campaign_data` tem `objective`, `objective_metric_label`, `objective_metric_value`, mas nenhuma function envia e a RPC `175` os descarta/ignora.

Recomendação:
1. **Ajustar as 2 functions** para buscar e enviar o objetivo.
   - Meta: no fetch por campanha × dia, somar `objective` ao `fields=` (nó campaign) — vem como `OUTCOME_LEADS`, `OUTCOME_SALES`, `OUTCOME_TRAFFIC`, `OUTCOME_AWARENESS`, `OUTCOME_ENGAGEMENT`, etc. Mapear `objective_metric_label`/`objective_metric_value`: OUTCOME_LEADS→(leads, leads); OUTCOME_SALES→(purchases, sales); OUTCOME_TRAFFIC→(link_clicks, clicks); OUTCOME_AWARENESS→(impressions, impressions). Essa é a leitura mais coerente com o `COALESCE`/overwrite da RPC 00174.
   - Google: buscar `campaign.advertising_channel_type` (e `campaign_goal_*` se disponível) no GAQL por campanha × dia. Mapear `objective_metric_label`/`value` a partir de conversions/conversionsValue.
2. **Ajustar a RPC `upsert_campaign_data_batch` (175)** para incluir `objective_metric_label` e `objective_metric_value` no INSERT e no `ON CONFLICT DO UPDATE` (com `COALESCE` no label, como em 00174), e atualizar `objective` no update também (não só insert). Sem isso, ajustar só as functions não resolve.
3. Decidir se `reach`/`leads` no Google ficam sempre 0 ou se busca `metrics.reach` (parcial) — documentar.

### Gap B — Demográficos de campanha sem escritor
`campaign_demographics` existe e é consumida, mas nada a popula. O usuário pede criar a function aqui no mesmo workflow, e trazer Google também.

Recomendação: nova edge function (ex.: `get-ads-demographics`), padrão das duas de ads (resolve token, lê conexões, `persist`, `mode sync|backfill`, `campaign_ids`):
- Meta: `GET /{act_id}/insights?fields=spend,impressions,clicks,actions&breakdowns=age,gender,device,region,city&time_increment=1&level=campaign`. Mapear `age_range` (18-24 etc.), `gender`, `device`, `state`/`city` (region/city vêm como códigos — pode precisar de lookup de nome ou guardar o código). `conversions` = soma de actions relevantes.
- Google Ads: GAQL com `segments.age_range, segments.gender, segments.device, segments.geo_target_city, segments.geo_target_region, segments.geo_target_country` + `metrics.impressions, metrics.clicks, metrics.cost_micros, metrics.conversions`, `FROM campaign` agregado por dia. Mapear `platform='google'`.
- Persistir via nova RPC `upsert_campaign_demographics(p_records JSONB)` (mesmo estilo da `175`). **Atenção ao bug da constraint UNIQUE da 035** (não inclui `hour_of_day`) — ou gravar demográficos só em granularidade dia (sem hora), ou ajustar a constraint antes. Para o heatmap por hora no Meta, o `breakdowns` não dá hora; a hora viria de `time_increment=1` + `hourly_stats_aggregated_by_advertiser_time_zone` (campo separado) — avaliar viabilidade.

### Gap C — Insights orgânicos (FB Page + Instagram) inexistentes
Bloco inteiro ausente. O usuário pede criar tabela + function + workflow.

Recomendação:
1. **Nova tabela** (Banco A) `organic_insights` (ou `social_insights`): `id, organization_id, client_id, platform ('facebook'|'instagram'), metric_name TEXT, metric_value NUMERIC, period_date DATE, period_type ('day'|'week'|'days_28'), created_at, updated_at`, UNIQUE por `(client_id, platform, period_date, metric_name, period_type)`. Alternativa wide: uma coluna por métrica — menos flexível. Recomendo modelo longo (metric_name/value) pela quantidade de métricas do IG.
2. **Nova function** `get-organic-insights`: FB Page → `GET /{page_id}/insights?metric=page_impressions,page_reach,page_engaged_users,page_follows,page_fans&period=day`; Instagram → `GET /{ig_user_id}/insights?metric=impressions,reach,profile_views,follower_count,email_contacts,phone_call_clicks,text_message_clicks&period=day` (mais `media` se quiser por post). Token resolvido via `meta-credential-provider` (já existe `facebook_page_id`/`instagram_account_id` em `meta_connections`). Requer escopos `pages_read_engagement`, `instagram_basic`, `pages_show_list`.
3. **Workflow n8n** (igual ao de ads): branches cron/manual/backfill, chama a function com `persist=true`, atualiza `sync_status` em uma integração de orgânico (provavelmente nova `platform` em `client_integrations`, ex.: `'facebook_organic'`/`'instagram_organic'`, ou reutilizar `meta` com flag de tipo).
4. **Hook frontend** `useOrganicInsights` + aba no PerformancePage.

### Gap D — Regra `bank-b-schema-sync` (escopo)
`campaign_data`, `campaign_demographics`, `daily_metrics` são tabelas do **Banco A** (shared agency). A regra `bank-b-schema-sync` aplica-se **só ao Banco B** (per-client, `migrations/bank_b_full_schema.sql` + inline em `provision-client-db/index.ts`). Confirmei via `migrations/034_bank_b_crm_schema.sql` e specs que demográficos/ads são Banco A. Logo, criar/alterar essas tabelas **NÃO** dispara o checklist do `bank_b_full_schema.sql`. A regra só entrará em jogo se alguma tabela orgânica nova for decidida como Banco B (improvável — orgânicos são dado de cliente da agência, Banco A). Documentar a decisão no PR.

### Gap E — Bug latente da UNIQUE de `campaign_demographics` (040)
A migration 040 adiciona `hour_of_day`/`day_of_week` mas não altera a UNIQUE de 035 (o `DO $$` é no-op). Se a nova function de demográficos gravar mais de um segmento por mesma `(org,client,date,platform,campaign_id,age_range,gender,device,city)` diferindo só em hora, a 2ª inserção quebra a constraint. Recomendação: antes de escrever demográficos por hora, reformular a constraint (ou gravar sem granularidade de hora e manter o fallback do hook, que já deriva `day_of_week` de `period_date`).

---

## Arquivos relevantes (para o implementador)

Tabelas (ler antes de mexer):
- `c:\automacoes\CRM\supabase\migrations\00050_hub_performance_schema.sql`
- `c:\automacoes\CRM\supabase\migrations\00168_add_revenue_to_campaign_data.sql`
- `c:\automacoes\CRM\supabase\migrations\00171_add_objective_reach_to_campaign_data.sql`
- `c:\automacoes\CRM\supabase\migrations\00172_add_campaign_objective_metrics.sql`
- `c:\automacoes\CRM\supabase\migrations\00173_fix_campaign_data_constraint.sql`
- `c:\automacoes\CRM\supabase\migrations\00174_fix_campaign_constraint_and_rpc.sql`
- `c:\automacoes\CRM\supabase\migrations\00176_rpc_campaign_data_public.sql`
- `c:\automacoes\CRM\migrations\035_campaign_demographics.sql`
- `c:\automacoes\CRM\migrations\040_campaign_demographics_heatmap.sql`
- `c:\automacoes\CRM\supabase\migrations\20260501000000_add_tenant_id_columns.sql`

Functions (a ajustar / criar):
- `c:\automacoes\C8 Control\supabase\functions\get-ads-metrics\index.ts`
- `c:\automacoes\C8 Control\supabase\functions\get-google-ads-metrics\index.ts`
- `c:\automacoes\C8 Control\migrations\175_upsert_campaign_data_batch.sql` (RPC em uso — precisa do ajuste de objetivo)
- `c:\automacoes\C8 Control\supabase\functions\meta-credential-provider` (resolução de token, padrão a reusar)
- `c:\automacoes\C8 Control\supabase\functions\trigger-ads-sync\index.ts` (orquestrador)

Frontend:
- `c:\automacoes\CRM\src\hooks\useHubPerformance.ts` (campaign_data, daily_metrics)
- `c:\automacoes\CRM\src\hooks\useCampaignDemographics.ts` (demográficos)
- `c:\automacoes\CRM\src\types\hub_performance.ts` (tipos CampaignData/DailyMetrics)

Notas:
- Há **três** diretórios de migration: `CRM\supabase\migrations\` (00050/001xx), `CRM\migrations\` (035/040/bank_b), `C8 Control\migrations\` (174/175) e `C8 Control\supabase\migrations\` (espelho). Confirmar onde cada nova migration deve ir conforme o banco alvo (A vs B).
