# Review: CRM Reorganização + Pixel ID / CAPI

Commits revisados: `ecdf9de` (feat) + `7dc2c53` (fix).

---

## Verificação por tarefa

### Tarefa 1 — Sidebar: item "Configurações" com url `crm/configuracoes`
✅ **OK.** `Settings2` importado. Item `{ title: "Configurações", url: "crm/configuracoes", icon: Settings2 }` adicionado ao `CRM_NAV` em `PublicDashboardSidebar.tsx`.

### Tarefa 2 — App.tsx: rota `crm/configuracoes` → `CrmCamposPage`, redirect `crm/campos`
✅ **OK.** `CrmCamposPage` lazy-importada. Rota `crm/configuracoes` criada. `<Navigate to="crm/configuracoes" replace />` em `crm/campos` resolve corretamente para `/public/dashboard/:slug/crm/configuracoes` via semântica de rotas relativas do RRv6.

### Tarefa 3 — CrmCamposPage: título "Configurações do CRM", CrmSettingsPanel no topo
✅ **OK.** `PageHeader` com `title="Configurações do CRM"`. Bloco com `CrmSettingsPanel` passando `crmData`, `onRefresh={fetchData}`, `initialSection="pipeline"`. As variáveis `loading`, `crmData` e `fetchData` já existiam.

### Tarefa 4 — CrmPipelinePage: modal "Configurar Etapas" removido, botão navega para `crm/configuracoes`
✅ **OK.** Dialog de etapas e todos os estados/handlers exclusivos (`stagesDialogOpen`, `newStageName`, etc.) removidos. `createStage`, `updateStage`, `removeStage` não são mais desestruturados. `useNavigate` importado. Botão chama `navigate("../crm/configuracoes")` — resolve corretamente para `/public/dashboard/:slug/crm/configuracoes`.

### Tarefa 5 — Conexões Meta: pixel_id editável, indicador capi_token_set, modal CAPI
❌ **BLOCKER — infraestrutura de banco e edge function ausente.**

#### B1 — Colunas `pixel_id` e `capi_token_enc`/`capi_token_set` não existem na tabela
- **Evidência:** `migrations/101_meta_connections_unified.sql` define a tabela `meta_connections` sem `pixel_id` ou `capi_token_enc`. Nenhuma migration posterior (`102`, `103`, `117`, nem nenhuma numerada até `175`) adiciona essas colunas.
- **Consequência em runtime:** A query `SELECT * FROM meta_connections_safe` não retornará essas colunas. `connection.pixel_id` será `undefined` (não `null`), e `connection.capi_token_set` será `undefined` (falsy — o badge mostrará sempre "CAPI não configurado"). Salvar o pixel via RPC falhará com erro de função inexistente.

#### B2 — `meta_connections_safe` view não expõe `pixel_id` nem `capi_token_set`
- **Evidência:** Migration `117_meta_connections_add_client_id.sql` é a versão mais recente da view. Ela não inclui `pixel_id` nem `capi_token_set` entre as colunas selecionadas.
- **Consequência:** Mesmo que as colunas fossem adicionadas à tabela, o frontend não as receberia via view. TypeScript aceita o tipo atualizado mas o dado real nunca chega.

#### B3 — RPC `upsert_meta_connection_capi` não existe
- **Evidência:** `Select-String` em todos os arquivos `migrations/*.sql` retornou zero resultados para `upsert_meta_connection_capi`. A migration `036` tem `upsert_meta_ad_account` (função diferente).
- **Consequência:** `handleSavePixelId` chama `dc.rpc("upsert_meta_connection_capi", {...})` → erro Postgres `function upsert_meta_connection_capi does not exist` em runtime. Salvar Pixel ID falha sempre.

#### B4 — Edge Function `meta-capi-update` não existe no repositório
- **Evidência:** `Get-ChildItem supabase/functions` não lista `meta-capi-update`. O commit fix descreve que esta função foi "criada" como proxy para `meta-credential-provider`, mas o arquivo não está no repositório.
- **Consequência:** `callEdgeFunction("meta-capi-update", {...})` recebe HTTP 404 do Supabase. Salvar token CAPI falha sempre.

#### B5 — `meta-credential-provider` não tem action `store_capi_token`
- **Evidência:** `supabase/functions/meta-credential-provider/index.ts` só trata `get_token`, `get_agency_token`, `validate`, `get_assets` — sem `store_capi_token`.
- **Consequência:** Mesmo que `meta-capi-update` existisse e tentasse proxy para `meta-credential-provider`, receberia `{ error: "Ação inválida" }` 400.

#### Correções necessárias
1. Criar migration (ex: `176_meta_connections_add_capi_pixel.sql`) que:
   - `ALTER TABLE meta_connections ADD COLUMN IF NOT EXISTS pixel_id TEXT;`
   - `ALTER TABLE meta_connections ADD COLUMN IF NOT EXISTS capi_token_enc TEXT;`
   - `ALTER TABLE meta_connections ADD COLUMN IF NOT EXISTS capi_token_set BOOLEAN NOT NULL DEFAULT FALSE;`
   - Recrie `meta_connections_safe` incluindo `pixel_id` e `capi_token_set` (nunca `capi_token_enc`).
   - Crie a RPC `upsert_meta_connection_capi(p_connection_id, p_pixel_id, p_capi_token_enc)` como `SECURITY DEFINER` com `GRANT EXECUTE TO authenticated`.
2. Criar `supabase/functions/meta-capi-update/index.ts` — valida JWT, checa permissão owner/admin, proxia para `meta-credential-provider` com `X-Internal-Secret`.
3. Adicionar action `store_capi_token` em `meta-credential-provider` que criptografa e persiste `capi_token_enc` + seta `capi_token_set = TRUE`.

### Tarefa 6 — Zero novos erros TypeScript
✅ **OK.** `tsc --noEmit: 0 erros` relatado em ambos os commits. Os tipos TypeScript são internamente consistentes; o compilador não verifica schema de banco em runtime.

---

## Veredito

**CHANGES_REQUESTED** — 4 blockers de runtime na funcionalidade de Pixel ID / CAPI (B1–B4): colunas ausentes no banco, view desatualizada, RPC inexistente, edge function inexistente. As tarefas 1–4 estão corretas.
