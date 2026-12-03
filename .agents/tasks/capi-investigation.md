# Investigação CAPI — Relatório

**Data:** investigação executada em sessão de planejamento  
**Escopo:** três áreas — CRM Pipeline/Configurações, meta_connections Pixel/CAPI, Workflows N8N

---

## Área 1 — Configuração de Funil/Pipeline no CRM

### Respostas diretas

**1. Onde estão as configurações de etapas do pipeline hoje?**

Existem **dois locais** com essa funcionalidade, ambos ativos:

| Local | Arquivo | Rota |
|-------|---------|------|
| Modal inline na página do kanban | `src/pages/public-dashboard/CrmPipelinePage.tsx` | `crm/pipeline` |
| Painel de configurações standalone | `src/components/crm/CrmSettingsPanel.tsx` (versão legada) e `src/pages/public-dashboard/components/CrmSettingsPanel.tsx` (versão public-dashboard) | Sem rota própria — embutido no `CrmCamposPage` |

O botão **"Configurar Etapas"** em `CrmPipelinePage.tsx` (linha ~274) abre um `<Dialog>` inline com CRUD de etapas, mas **sem suporte a múltiplos funis** — só lida com `stages` globalmente sem `pipeline_id`. A versão em `CrmSettingsPanel.tsx` (public-dashboard) suporta múltiplos funis com seleção de pipeline ativo e `conversion_stage_id`.

**2. Onde está a opção 'Campos' no CRM?**

O arquivo `src/pages/public-dashboard/CrmCamposPage.tsx` **existe mas NÃO está roteado** em `App.tsx`. Não há rota `crm/campos` nem `crm/configuracoes` registrada. A página está implementada (com suporte a campos padrão + personalizados por entidade `contact | deal | product`) mas inacessível via navegação.

A `CrmSettingsPanel` que contém as abas "Pipeline" e "Campos" é renderizada **dentro de `CrmCamposPage`** quando o usuário clica "Novo Campo" — mas como `CrmCamposPage` não tem rota, nenhum usuário consegue acessar isso normalmente.

No sidebar (`PublicDashboardSidebar.tsx`, linhas 36–40), o `CRM_NAV` lista:
- `crm/clientes`
- `crm/pipeline`
- `crm/produtos`
- `configuracoes/formularios`

Não há entrada de "Campos" nem "Configurações do CRM".

**3. Quais são as tabelas de pipeline/stage no banco?**

| Tabela | Descrição |
|--------|-----------|
| `public.client_crm_pipelines` | Um funil por linha; colunas: `id, client_id, organization_id, name, description, is_default, conversion_stage_id, created_at, updated_at` |
| `public.client_crm_pipeline_stages` | Etapas de cada funil; colunas: `id, client_id, organization_id, pipeline_id, name, color, order` |
| `public.client_crm_custom_fields` | Campos personalizados por entidade (`contact | deal | product`) |
| `public.crm_client_plans` | Plano CRM por cliente, com `max_pipelines, max_stages` override |

RPCs principais: `get_crm_data`, `manage_crm_pipeline`, `manage_crm_stage`, `manage_crm_custom_field`.

**4. Existe coluna `is_conversion_stage` ou `etapa de conversão`?**

**Sim.** Migration `177_crm_pipeline_limits.sql` adicionou a coluna **`conversion_stage_id UUID`** na tabela `client_crm_pipelines` (referencia `client_crm_pipeline_stages.id ON DELETE SET NULL`). Isso permite vincular uma etapa de cada funil como "etapa de conversão". O `CrmSettingsPanel` (public-dashboard) já tem um `<Select>` para isso na UI (linhas ~460–490 do arquivo), mas como a página que o contém não tem rota registrada, o campo funciona mas está inacessível.

A função `get_crm_data` retorna `conversion_stage_id` em cada pipeline no array `pipelines`.

---

## Área 2 — Pixel e Token CAPI na meta_connections

### Respostas diretas

**1. Existe coluna de Pixel ID em `meta_connections`?**

**Não.** A tabela `meta_connections` (migration `101_meta_connections_unified.sql`) armazena ativos como `facebook_page_id`, `instagram_account_id`, `waba_id`, `ad_account_id`, `catalog_id` — mas **não tem `pixel_id`**.

O Pixel ID (`meta_pixel_id`) fica na tabela **`client_ai_settings`**, coluna adicionada pela migration `065_bank_b_to_bank_a_migration.sql` (linha 342). Confirmado pela view `client_ai_settings_safe` em `079_client_ai_settings_branding.sql` que inclui `meta_pixel_id` no SELECT.

**2. Existe coluna de token CAPI em `meta_connections`?**

**Não em `meta_connections`**, mas **existe em outra tabela.** A migration `098_tracking_and_lead_forms.sql` criou a tabela `public.client_gtm_settings` com as colunas:
- `meta_capi_token TEXT` — token CAPI por cliente (nunca exposto ao frontend)
- `meta_capi_token_set BOOLEAN` — flag de presença do token

A view `client_gtm_settings_safe` expõe apenas `meta_capi_token_set` (nunca o token em si).

**3. Em qual migration seria melhor adicionar Pixel ID e token CAPI em `meta_connections`?**

As colunas já existem, mas estão fragmentadas:
- `meta_pixel_id` → `client_ai_settings` (migration 065)
- `meta_capi_token` → `client_gtm_settings` (migration 098)

O pedido do usuário é consolidar **Pixel ID e token CAPI junto com as outras credenciais Meta em `meta_connections`**. A próxima migration disponível é **`180_...`** (o número mais alto existente é `179_performance_organico_enabled.sql`).

A nova migration `180_meta_connections_capi.sql` deve adicionar em `meta_connections`:
```sql
ALTER TABLE public.meta_connections
  ADD COLUMN IF NOT EXISTS pixel_id TEXT,
  ADD COLUMN IF NOT EXISTS capi_token TEXT,            -- cifrado, igual ao access_token_encrypted
  ADD COLUMN IF NOT EXISTS capi_token_set BOOLEAN NOT NULL DEFAULT false;
```

E atualizar a view `meta_connections_safe` para incluir `pixel_id` e `capi_token_set` (nunca `capi_token`).

---

## Área 3 — Workflows N8N de Ads

### Respostas diretas

**1. Existe algum workflow de CAPI já criado?**

**Não.** Busca em todos os 44 arquivos JSON em `docs/n8n_workflows/` por `capi|CAPI|conversions_api|pixel` retornou **zero matches**. Nenhum workflow de Conversions API existe.

**2. Qual workflow seria o melhor lugar para adicionar o trigger de CAPI?**

Existem dois candidatos, com propósitos diferentes:

| Workflow | Arquivo | Propósito atual |
|----------|---------|----------------|
| **`n8n_workflow_leads.json`** | Nodes: `Webhook Leads`, `Notificar Equipe`, `Respond` | Recebe leads de formulários — disparo imediato ao captar lead |
| **`n8n_workflow_marketing.json`** | Nodes: `Meta Ads API1`, `Normalizar Meta1`, `Upsert campaign_data`, etc. | Sincroniza métricas de campanhas periodicamente |

Para o caso de uso descrito (disparar CAPI quando o lead chega a uma **etapa de conversão do CRM**), o lugar correto é um **workflow novo** ou uma extensão do `n8n_workflow_leads.json`. A lógica seria:

1. Webhook acionado pelo CRM quando `stage_id == conversion_stage_id` de um pipeline
2. N8N busca `pixel_id` e `capi_token` da `meta_connections` para aquele cliente
3. N8N chama a Meta Conversions API (`graph.facebook.com/v18.0/{pixel_id}/events`) com evento `Purchase` ou `CompleteRegistration`

O workflow `n8n_workflow_marketing.json` **já tem o mapeamento de `purchase`** no código do node `Normalizar Meta1`:
```js
sales: parseInt(actions.find(a => a.action_type === 'purchase')?.value || 0),
revenue: parseFloat(actionValues.find(a => a.action_type === 'purchase')?.value || 0),
```
Mas isso é para leitura de métricas de campanha, não para **envio** de eventos CAPI.

**3. O workflow de Sync Ads tem alguma seção de eventos de conversão?**

**Não.** O workflow `Sync Ads Metrics (Meta + Google).json` tem 13 nodes, todos focados em **sincronização periódica de métricas** (`get-ads-metrics` Edge Function → `Upsert campaign_data` Supabase). Não há nenhuma seção de envio de eventos server-side. O Meta Ads (Sync)1 chama a Edge Function `get-ads-metrics` via POST para buscar dados — não envia eventos para a Meta.

---

## Conclusões e Recomendações

### CRM — Reorganização de Configurações

**Problema:** As configurações de etapas estão dentro da página de kanban (`crm/pipeline`) como um modal acessório. `CrmCamposPage` existe mas não tem rota. A `CrmSettingsPanel` (que tem suporte a funis + etapas + campos + `conversion_stage_id`) já está implementada mas inacessível.

**Recomendação:**
1. Criar rota `crm/configuracoes` em `App.tsx` apontando para `CrmCamposPage`.
2. Renomear a opção "Campos" na sidebar para "Configurações" (ou adicionar nova entrada "Configurações" no `CRM_NAV`).
3. Expandir `CrmCamposPage` para incluir a seção de Pipeline (funis + etapas) que hoje está só no modal de `CrmPipelinePage` — ou simplesmente exibir o `CrmSettingsPanel` completo (que já tem as abas Pipeline e Campos).
4. Remover o botão "Configurar Etapas" de `CrmPipelinePage` ou substituí-lo por um link para a nova página.

A `conversion_stage_id` já existe no banco e na UI do `CrmSettingsPanel` — só precisa estar acessível.

### meta_connections — Pixel ID e CAPI Token

**Problema:** `meta_pixel_id` está em `client_ai_settings` e `meta_capi_token` em `client_gtm_settings`. O usuário quer que fiquem junto com as credenciais Meta em `meta_connections`.

**Recomendação:**  
Criar migration `180_meta_connections_capi.sql` adicionando `pixel_id`, `capi_token` (cifrado), e `capi_token_set` em `meta_connections`. Atualizar `meta_connections_safe` para expor `pixel_id` e `capi_token_set`. O token CAPI segue o mesmo padrão de segurança do `access_token_encrypted` — cifrado em AES-GCM, nunca retornado ao frontend.

Manter as colunas antigas em `client_ai_settings` e `client_gtm_settings` por compatibilidade (não removê-las agora).

### N8N — CAPI Workflow

**Problema:** Não existe workflow de CAPI. O trigger correto é a mudança de etapa no CRM para a etapa marcada como `conversion_stage_id`.

**Recomendação:**  
Criar novo workflow `n8n_workflow_capi.json` com:
1. **Webhook** recebendo `{ client_id, pipeline_id, stage_id, lead_id, contact }` — disparado pelo CRM quando lead muda de etapa
2. **Verificar** se `stage_id == conversion_stage_id` do pipeline
3. **Buscar** `pixel_id` e `capi_token` de `meta_connections` (nova coluna da migration 180)
4. **Montar payload** do evento CAPI (SHA-256 de email/telefone, fbclid, fbc, fbp)
5. **HTTP POST** para `https://graph.facebook.com/v18.0/{pixel_id}/events`
6. **Registrar** resultado em `client_tracking_events` (tabela já existente da migration 098)

O webhook no CRM pode ser acionado pelo hook de update do Supabase (`on_stage_change`) ou por chamada direta do frontend/Edge Function quando o lead é movido.

---

## Arquivos citados por área

### Área 1 — CRM Pipeline
- `c:\automacoes\CRM\src\App.tsx` — rotas (linha 177–180): sem `crm/configuracoes`
- `c:\automacoes\CRM\src\pages\public-dashboard\CrmPipelinePage.tsx` — rota `crm/pipeline`, modal de etapas
- `c:\automacoes\CRM\src\pages\public-dashboard\CrmCamposPage.tsx` — página "Campos" sem rota
- `c:\automacoes\CRM\src\pages\public-dashboard\components\CrmSettingsPanel.tsx` — painel unificado Pipeline + Campos
- `c:\automacoes\CRM\src\components\crm\CrmSettingsPanel.tsx` — versão legada (usa `supabase` direto)
- `c:\automacoes\CRM\src\pages\public-dashboard\PublicDashboardSidebar.tsx` — `CRM_NAV` linhas 36–40
- `c:\automacoes\C8 Control\migrations\177_crm_pipeline_limits.sql` — `conversion_stage_id` em `client_crm_pipelines`

### Área 2 — meta_connections / CAPI
- `c:\automacoes\C8 Control\migrations\101_meta_connections_unified.sql` — estrutura de `meta_connections` (sem pixel nem CAPI)
- `c:\automacoes\C8 Control\migrations\098_tracking_and_lead_forms.sql` — `client_gtm_settings` com `meta_capi_token`
- `c:\automacoes\C8 Control\migrations\079_client_ai_settings_branding.sql` — view confirma `meta_pixel_id` em `client_ai_settings`
- `c:\automacoes\C8 Control\migrations\179_performance_organico_enabled.sql` — última migration (próxima = 180)

### Área 3 — N8N Workflows
- `c:\automacoes\C8 Control\docs\n8n_workflows\Sync Ads Metrics (Meta + Google).json` — sem CAPI
- `c:\automacoes\C8 Control\docs\n8n_workflows\n8n_workflow_marketing.json` — tem lógica de `purchase` em leitura, sem envio CAPI
- `c:\automacoes\C8 Control\docs\n8n_workflows\n8n_workflow_leads.json` — webhook simples de leads
- `c:\automacoes\C8 Control\docs\n8n_workflows\meta_inbound_client.json` — bot de atendimento Meta
- `c:\automacoes\C8 Control\docs\n8n_workflows\meta_inbound_agency.json` — bot de atendimento agência
