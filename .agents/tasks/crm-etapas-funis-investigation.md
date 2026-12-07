# Investigação — Etapas e Funis do CRM (C8 Control)

## Resumo (respostas diretas)

1. **Tabelas**: funis vivem em `client_crm_pipelines` (id, client_id, organization_id, name, description, is_default, **conversion_stage_id**, created_at, updated_at). Etapas vivem em `client_crm_pipeline_stages` (id, client_id, organization_id, **pipeline_id**, name, "order", color, bank_b_id, created_at). O frontend lê/ escreve pelas views de compatibilidade `crm_pipelines` e `crm_pipeline_stages` (migration 077/082).
2. **RPCs**: sim, completas. `manage_crm_pipeline(p_client_id, p_action, p_pipeline_id, p_name, p_description, p_is_default, p_conversion_stage_id)` (create/update/delete, com limites por plano e seed de 6 etapas ao criar funil), `manage_crm_stage(p_client_id, p_action, p_stage_id, p_pipeline_id, p_name, p_color, p_order)` (create/update/delete/reorder), `get_crm_data(p_client_id)` (retorna pipelines + stages + campos + limites `max_pipelines`/`max_stages` + `pipeline_count`), `get_crm_effective_limits(p_client_id)`. Todas SECURITY DEFINER, concedidas a `authenticated`/`anon`/`service_role` (migration 177 é a versão vigente — 175 é uma versão anterior duplicada).
3. **CrmPipelinePage.tsx faz CRUD** — mas pelo caminho legado, de etapa única, sem noção de funil: usa o hook `useCrmPipeline` que insere/atualiza/exclui direto na view `crm_pipeline_stages` (sem `pipeline_id`). O CRUD completo de funis + etapas + etapa de conversão **já existe** em `src/pages/public-dashboard/components/CrmSettingsPanel.tsx` via RPCs, hoje embutido dentro da CrmCamposPage (aba "Pipeline").
4. **UI**: stack shadcn/radix completa (`src/components/ui/` — dialog, select, switch, tabs etc.), `@dnd-kit/core`+`sortable`+`utilities` instalados e já usados na CrmPipelinePage para drag-and-drop de deals. Toast via `sonner`.
5. **Campo de conversão**: existe — `conversion_stage_id` (UUID FK → `client_crm_pipeline_stages`, `ON DELETE SET NULL`) em `client_crm_pipelines`, adicionada na migration 177. Porém **nenhuma lógica backend** consome esse campo: só o seletor no CrmSettingsPanel (linha ~570) o lê/grava. Mover um lead/deal para a etapa de conversão não dispara nada hoje.

## Evidência

### Modelo de dados

- `migrations/081_crm_leads_pipeline_custom_fields.sql`
  - Linha ~30: `CREATE TABLE client_crm_pipelines (id, client_id, organization_id, name, description, is_default, created_at, updated_at)`.
  - Linha ~53: `ALTER TABLE client_crm_pipeline_stages ADD COLUMN pipeline_id UUID REFERENCES client_crm_pipelines(id) ON DELETE CASCADE`.
  - Trigger `trg_crm_pipeline_single_default`: garante um único funil default por cliente.
  - Trigger `trg_crm_stage_limit` (v1, 12 etapas fixas); `manage_crm_pipeline`/`manage_crm_stage` originais (§14–15).
  - RLS: policy `authenticated_access` (all, true) nas tabelas novas.
- `migrations/065_bank_b_to_bank_a_migration.sql` (linha ~127): cria `client_crm_pipeline_stages` com `organization_id NOT NULL`, `color TEXT DEFAULT '#6366f1'`, `"order"`, `bank_b_id`.
- `migrations/177_crm_pipeline_limits.sql` (vigente; 175 é idêntica anterior):
  - §A/B: `max_pipelines` (default 3) em `c8_plans`, override `max_pipelines`/`max_stages` em `crm_client_plans`.
  - §C: `ALTER TABLE client_crm_pipelines ADD COLUMN conversion_stage_id UUID REFERENCES client_crm_pipeline_stages(id) ON DELETE SET NULL`.
  - §D: `get_crm_effective_limits(p_client_id) → (eff_max_pipelines, eff_max_stages)`.
  - §E: `check_crm_stage_limit` dinâmico (limite por plano, erro `stage_limit_reached: limite de N etapas`).
  - §F: `manage_crm_pipeline` com `p_conversion_stage_id`; ao criar funil semeia 6 etapas (Lead, Contato, Negociação, Proposta, Contrato, Sem Sucesso); delete bloqueado se for o único funil ou houver leads vinculados.
  - §G: `get_crm_data` retorna `pipelines` (inclui `conversion_stage_id`), `stages` (só as com `pipeline_id IS NOT NULL`), `custom_fields`, `max_pipelines`, `max_stages`, `pipeline_count`.
  - `manage_crm_stage` (§15 da 081, ainda vigente): create exige `p_pipeline_id`, calcula próxima ordem, copia organization_id do funil; delete bloqueado se houver `client_crm_leads` na etapa; reorder só seta `"order"` da etapa (não compacta as demais).
- `migrations/077_bank_a_compat_views.sql` + `082_crm_views_writable.sql`: views `crm_pipelines`, `crm_pipeline_stages`, `crm_deals`, `crm_leads` etc. com triggers INSTEAD OF. **Atenção**: o trigger `_iof_crm_pipeline_stages` no INSERT não grava `pipeline_id` — stages criadas via view legada ficam com `pipeline_id NULL` e consequentemente **invisíveis** para `get_crm_data` (que filtra `pipeline_id IS NOT NULL`).

### Hooks

- `src/hooks/useCrmPipeline.ts`: queries/mutations diretos nas tabelas `crm_pipeline_stages` e `crm_deals` via `useDynamicClient` (dc). `CrmPipelineStage = { id, client_id, name, order, color, created_at }` — **sem pipeline_id**. Tem `seedDefaultStages` (5 etapas fixas, sem funil). É o hook usado pela CrmPipelinePage.
- `src/hooks/useFunnelStages.ts`: **não é do CRM de funis configuráveis** — é analytics do funil de leads por organization (chaves fixas tipo `leads_recebidos`, lê `lead_stage_history`). Não usar como base.
- Outros hooks CRM: `useCrmContacts`, `useCrmProducts`, `useCrmDeals`, `useCrmClientPlan` (limite de plano), todos via `useDynamicClient`.

### Páginas existentes

- `src/pages/public-dashboard/CrmPipelinePage.tsx`: kanban de deals (crm_deals) + dialog "Configurar Etapas" com CRUD de etapas **legado** (sem funil, limite 12 hardcoded, reorder manual up/down sem dnd). `canManageStages = ["owner","admin"]`.
- `src/pages/public-dashboard/CrmCamposPage.tsx`: chama `get_crm_data` + field configs e renderiza `CrmSettingsPanel` (public-dashboard) — que já tem as duas seções: "Pipeline" (funis + etapas + seletor de etapa de conversão, `Star` marca a etapa de conversão) e "Campos Personalizados" (15 tipos, migration 095).
- `src/components/crm/CrmSettingsPanel.tsx` e `PipelineSettingsModal.tsx`: versões irmãs (dashboard interna, via `supabase` global) das mesmas RPCs — reuso de padrão, mas as páginas novas devem seguir a versão public-dashboard (usa `dc = useDynamicClient()`).

### Rotas e sidebar

- `src/App.tsx` (linhas 300–304): rotas `crm`, `crm/clientes`, `crm/pipeline`, `crm/produtos`, `crm/campos` (lazy).
- `src/pages/public-dashboard/PublicDashboardSidebar.tsx`:
  - `CRM_NAV` (linha 37): Clientes, **Funis de Vendas → crm/pipeline**, Produtos.
  - `CRM_CONFIG_NAV` (linha 44): Campos → `crm/campos`; **Etapas → `crm/pipeline`; Funis → `crm/pipeline`** (ambos apontam para a mesma página — são os alvos a separar).
  - `CrmConfigSubGroup` (linha 176) já renderiza o subgrupo "Configurações" dentro do CRM (pedido da mensagem 11 já implementado).
- `PublicDashboardLayout.tsx` (linhas 32–35): role guards por rota (`/configuracoes/*` etc.); novas rotas `crm/etapas`/`crm/funis` precisam de entrada lá se quiserem guard (as rotas `crm/*` hoje não têm guard de role além do `crmEnabled` no sidebar; `canManage` owner/admin é aplicado dentro das páginas).

### Build/test

- `npm run build` (vite build), `npm test` (vitest run), `npm run lint`. Testes existentes em `src/pages/public-dashboard/__tests__/routeGuard.property.test.ts` e `src/hooks/__tests__/`.

## Conclusões e recomendações

1. **As duas páginas novas são na verdade uma extração/refator, não backend novo.** O banco e as RPCs já suportam tudo (funis múltiplos, etapas por funil, limite por plano, `conversion_stage_id`). Basta:
   - `CrmFunisPage` (ex. rota `crm/funis`): CRUD de funis via `manage_crm_pipeline` + `get_crm_data`, extraindo a coluna "Funis" do CrmSettingsPanel.
   - `CrmEtapasPage` (ex. rota `crm/etapas`): seletor de funil + CRUD de etapas via `manage_crm_stage`, com seletor de etapa de conversão (já existe no painel), estilo ClickUp (dnd-kit disponível para reorder; hoje o reorder da RPC só seta `"order"` — recomendo o padrão já usado na CrmPipelinePage: atualizar a etapa movida e a vizinha para trocar posições).
2. **Corrigir a duplicação de destino no sidebar**: `CRM_CONFIG_NAV` deve apontar Etapas → `crm/etapas` e Funis → `crm/funis`; criar as rotas no `App.tsx`; manter `crm/pipeline` (kanban) em "Funis de Vendas" do `CRM_NAV` ou renomear.
3. **Atualizar o hook**: estender `useCrmPipeline` (ou criar `useCrmFunis`) para incluir `pipeline_id` em `CrmPipelineStage` e nos queries/mutations, filtrando por funil ativo; a página do kanban deve passar a exibir as etapas do funil default/escolhido.
4. **Risco/bug a evitar**: não criar etapas pela view legada `crm_pipeline_stages` (o trigger INSTEAD OF não grava `pipeline_id`; a etapa fica órfã e some de `get_crm_data`). Usar sempre `manage_crm_stage`. O `seedDefaultStages` do hook legado também cria etapas sem funil — deve ser desativado/substituído pelo seed do RPC ao criar funil.
5. **Conversão**: `conversion_stage_id` é só um marcador. Se "disparar a conversão" deve ter efeito (ex.: lead que entra na etapa vira ganho/contabiliza conversão), é backend novo (trigger ou lógica no move) — fora do escopo desta investigação; recomendo levantar com o usuário.
6. **Limites**: respeitar `max_pipelines`/`max_stages` vindos de `get_crm_data` (já retornados) em vez do 12 hardcoded da CrmPipelinePage.
