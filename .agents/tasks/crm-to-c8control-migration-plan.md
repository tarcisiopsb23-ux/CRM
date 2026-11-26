# Plano de Migração CRM (deprecated) → C8 Control (canônico)

> Investigação READ-ONLY. Nenhum dos dois repos foi modificado. Nenhuma migration foi aplicada.
> Repo ANTIGO: `c:\automacoes\CRM` · Repo CANÔNICO: `c:\automacoes\C8 Control`

---

## Resumo (TL;DR)

Os dois repos compartilham as migrations `001`–`148` (idênticas em conteúdo) e divergem em **8 arquivos numerados**:

- **Só no CRM (7)** — candidatos a portar: `127`, `128`, `138`, `149`, `150`, `151`, `152`.
- **Só no C8 Control (1)** — `129_knowledge_base_client_rpcs.sql` (RPCs de base de conhecimento; **independente**, não conflita com nada portado).

Fora das migrations: `n8n-workflows` é **idêntico** (11/11). `supabase/functions` tem **1 função só no CRM** (`partner-token-login`) e **9 funções com conteúdo diferente**. `src` tem hooks/componentes/páginas só no CRM ligados às migrations 127/128/138, e `OmnichannelInboxPage.tsx` **só no C8 Control** (e quebraria com a migration 149). `package.json` idêntico; `supabase/config.toml` difere num bloco.

**Recomendação de numeração: MANTER a numeração original** de 127/128/138/149/150/151/152. Elas encaixam na ordem cronológica natural e o runner de migrations (idempotente, versionado por `schema_migrations`) aplica versões não-aplicadas em ordem de nome — funciona tanto para provisionamento novo (sequência 001→152) quanto para DBs C8 já existentes (aplica as 7 como novas).

**Migrations que exigem modificação/coordenação ANTES de aplicar:**
- **138** — cria um trigger `ON public.whatsapp_conversations`, mas no C8 Control essa tabela **já foi renomeada para `omni_conversations`** pela migration 143 (e `whatsapp_conversations` agora é uma **VIEW**). Trigger `AFTER` em view → erro. **Precisa fix** para apontar o trigger para `omni_conversations` (de forma defensiva).
- **149** — muda o retorno de `upsert_omni_contact_identity` de `UUID` para `JSONB`. O C8 Control tem callers que esperam `UUID` (`meta-webhook-client`, `OmnichannelInboxPage.tsx`). **Quebraria código existente** se portada sem os callers adaptados.
- Demais (127, 128, 150, 151, 152) aplicam de forma limpa e idempotente, mas **127/128/138 vêm em cluster com código de frontend/Edge Functions** que também precisa ser portado junto para a feature funcionar.

---

## 1. Diff confirmado de migrations

| Nº | Arquivo | Só no CRM | Só no C8 | Observação |
|----|---------|:---:|:---:|------------|
| 127 | `127_content_clients_and_supplier.sql` | ✅ | | content_clients + content_items.supplier_id + RPC |
| 128 | `128_partner_users_extend.sql` | ✅ | | partner_users (tipo/token) + partner_invite_tokens + RPC + RLS |
| 129 | `129_knowledge_base_client_rpcs.sql` | | ✅ | RPCs de knowledge base (client_knowledge_*) |
| 138 | `138_omni_agent_sessions_rpc.sql` | ✅ | | omni_agent_sessions + 3 RPCs + trigger |
| 149 | `149_omni_contact_channel_type_simplify.sql` | ✅ | | simplifica channel_type; upsert → JSONB |
| 150 | `150_get_or_create_omni_conversation.sql` | ✅ | | RPC get_or_create_omni_conversation |
| 151 | `151_get_or_create_agency_conversation.sql` | ✅ | | RPC get_or_create_agency_conversation |
| 152 | `152_omni_conversations_drop_legacy_fk.sql` | ✅ | | drop FK legada + contact_id nullable |

Migrations não-numeradas (`add_qualification_fields_to_leads.sql`, `APPLY_*`, `client_supabase_*`, `create_notifications.sql`) são **idênticas** nos dois repos. `supabase/migrations/` (baseline 00001–00081+) também é idêntica — é de lá que vem a tabela `suppliers` (`00006_dashboard_tables.sql`), usada pelas FKs de 127/128.

As 7 migrations só-CRM e a 129 só-C8 foram **lidas por inteiro**. As dependências diretas (104, 105, 118, 120, 141, 143, 144) foram comparadas com `Compare-Object` e são **byte-a-byte idênticas** entre os repos.

---

## 2. Análise de dependência/conflito

### 2.1 Migration 127 — content_clients & supplier_id
- **Depende de:** `118_content_ops_core.sql` (`content_items`, ambas as repos), `suppliers` (baseline `supabase/migrations/00006`, ambas), `clients`/`profiles`/`organizations` (baseline). **Todas existem no C8 Control.**
- `content_items` tem `client_id`, `assigned_to`, `assigned_to_type` (confirmado em `118`). O `supplier_id` é `ADD COLUMN IF NOT EXISTS` → idempotente.
- `content_clients` é `CREATE TABLE IF NOT EXISTS` + `IF NOT EXISTS` nos índices/trigger → idempotente.
- **Aplica de forma limpa.** Sem conflito.
- **Cluster de código (CRM-only):** `src/hooks/useContentClients.ts` (CRM-only), `src/pages/content/ContentClientPage.tsx` (CRM-only), `src/pages/content/ContentIndexPage.tsx` (CRM-only). O hook já trata a ausência da tabela (`useContentClients.ts:121`: "Execute a migration 127 no Supabase SQL Editor").

### 2.2 Migration 128 — partner_users extend & invite tokens
- **Depende de:** `120_content_ops_partners.sql` (`partner_users`, idêntica), `suppliers`, `clients`, `content_items`. Confirmado que `partner_users` tem `organization_id`, `login_key`, `real_email`, `partner_slug`, `full_name`, `active` (lidos por `validate_partner_invite_token`).
- `partner_invite_tokens` é `CREATE TABLE IF NOT EXISTS`. As colunas novas em `partner_users` são `ADD COLUMN IF NOT EXISTS`. RLS `content_items_partner_access` é `DROP POLICY IF EXISTS` + `CREATE` → idempotente.
- **Aplica de forma limpa.**
- **Cluster de código:** `partner-token-login` (Edge Function **só no CRM**), `partner-invite/index.ts` (**diferente** — CRM insere em `partner_invite_tokens`), `usePartnerUsers.ts` (**diferente** — CRM insere token). **Importante:** o portal `c:\automacoes\C8 Parceiro\src\pages\PartnerTokenLoginPage.tsx` **já chama** `partner-token-login` e a RPC `validate_partner_invite_token`. Ou seja, o fluxo de convite por token já está codado no portal parceiro, mas o **backend C8 Control ainda não tem** a migration 128 nem a EF `partner-token-login` → o fluxo está incompleto no C8 Control.

### 2.3 Migration 138 — omni_agent_sessions + RPCs + trigger  ⚠️ RISCO
- **Depende de:** `104_omnichannel_agency.sql` (`omni_agents` com `max_simultaneous`, `handles_whatsapp/instagram/facebook`, `profile_id`, `organization_id`; `omni_distribution_rules` com `organization_id`) — confirmado, idêntico nos repos. `whatsapp_conversations` (baseline) para o trigger.
- 138 foi **desenhada para rodar ANTES da 143** (rename): cria o trigger `trg_sync_omni_agent_load` `AFTER INSERT ... ON public.whatsapp_conversations`. A migration 143 (que o C8 Control **já tem aplicada**) renomeia `whatsapp_conversations` → `omni_conversations` e recria esse trigger em `omni_conversations` (passo 5 de 143), **assumindo que a função `sync_omni_agent_current_load` já existe** (criada por 138).
- **Problema central:** no C8 Control a 143 já rodou **sem a 138**. Hoje `whatsapp_conversations` é uma **VIEW** (`143_rename_whatsapp_tables.sql` passo 7: `CREATE OR REPLACE VIEW public.whatsapp_conversations AS SELECT * FROM public.omni_conversations`). Portar 138 como-está faria `CREATE TRIGGER ... ON public.whatsapp_conversations` (uma view) → **erro: "cannot create trigger on a view"** (trigger `AFTER` não vale em view).
- **Evidência de que a 138 falta no C8 Control:** o doc `CRM/.agents/tasks/agency-chat-audit.md` (linha ~156) afirma `omni_agent_sessions` "❌ Não foi criada. A migration 104 tem os campos de sessão diretamente na omni_agents". E `attendance-review.md` descreve a 138 + `meta-webhook-agency` + `ChatAttendanceSection.tsx` como um **cluster de feature**.
- **Risco secundário:** a 138 adiciona `UNIQUE (organization_id)` em `omni_distribution_rules` dentro de `DO $$ IF NOT EXISTS(constraint) $$`, mas **não deduplica** linhas existentes. Se um DB C8 já tiver >1 regra por organização, o `ADD CONSTRAINT UNIQUE` falha. Depende de estado de dados (não dá para confirmar sem DB).
- **Fix necessário (ver seção 5).**
- **Cluster de código:** `supabase/functions/meta-webhook-agency/index.ts` (**diferente** — roteamento por canal, citado em `attendance-review.md`), `src/components/settings/ChatAttendanceSection.tsx` (CRM-only), `src/components/settings/N8nSection.tsx` (**diferente**), `src/pages/SettingsPage.tsx` (**diferente**), `src/components/settings/index.ts` (**diferente**).
- **Callers dos RPCs da 138** (`set_omni_agent_status`, `get_next_available_omni_agent`, `ensure_omni_agent`): **nenhum caller TS/n8n** no código (apenas em docs `.agents`). Logo, portar a 138 sem os callers não quebra nada, mas a feature de atendimento fica sem consumo até o frontend ser portado.

### 2.4 Anomalia da migration 129 (só no C8 Control)
- `129_knowledge_base_client_rpcs.sql` cria RPCs `get/insert/update/delete_knowledge_{faq,policy,service}` sobre `client_knowledge_*` (tabelas da `106_agent_configs_knowledge_base.sql`, **presente em ambos** os repos).
- **Independente** de 127/128/138/149–152. Não cria/altera nenhum objeto que essas tocam.
- **Sem conflito** com portar 127/128 antes dela: a ordem 127 < 128 < 129 < 130 é válida e 129 não depende de nada de 127/128 nem vice-versa.
- Decisão: **manter 129 como está no C8 Control**; não precisa renumerar nada. (É apenas um acréscimo que o CRM nunca recebeu — fora do escopo CRM→C8. Opcionalmente, espelhar 129 no CRM para paridade, mas não foi pedido.)

### 2.5 Migration 149 — simplify channel_type + upsert → JSONB  ⚠️ RISCO
- **Depende de:** `141_omni_contacts_unified.sql` (`omni_contact_identities`, `upsert_omni_contact_identity`). Confirmado: a assinatura em 141 é `upsert_omni_contact_identity(UUID, TEXT, TEXT, TEXT, TEXT) RETURNS UUID` — **exatamente** a que a 149 faz `DROP FUNCTION IF EXISTS` e recria `RETURNS JSONB`. Drop+recreate → limpo e idempotente.
- **Risco (quebra de contrato):** muda o tipo de retorno de `UUID` para `JSONB`. **Callers no C8 Control que esperam UUID:**
  - `supabase/functions/meta-webhook-client/index.ts` (~linha 354): `then(({ data: omniContactId }) => ... p_omni_contact_id: omniContactId as string)` — trata o resultado como UUID escalar.
  - `src/pages/public-dashboard/OmnichannelInboxPage.tsx` (~linhas 442, 518): `const { data: oid } = await supabase.rpc('upsert_omni_contact_identity', ...)` e usa `oid` como id.
- **O CRM já adaptou** esses callers: `meta-webhook-client` no CRM lê `(omniResult as { contact_id: string } | null)?.contact_id` (confirmado via diff das linhas ~348–378). Ou seja, portar a 149 **exige** portar a versão CRM do `meta-webhook-client`.
- **`OmnichannelInboxPage.tsx` é SÓ no C8 Control** (CRM não o tem). Logo **não há versão CRM para copiar** — é uma **adaptação manual** no próprio arquivo C8: trocar o uso de `oid` por `oid?.contact_id`.
- **Migração de dados irreversível:** a 149 faz `UPDATE omni_contact_identities SET channel_type='instagram' WHERE channel_type IN ('instagram_dm','instagram_comment')` (idem facebook) e recria o `CHECK` para só aceitar `whatsapp|instagram|facebook`. Qualquer INSERT direto com subtipos legados passa a falhar. Como toda escrita vai pela RPC `upsert_omni_contact_identity` (que normaliza), o risco é baixo, mas é **one-way**.

### 2.6 Migration 150 — get_or_create_omni_conversation
- **Depende de:** `client_channel_conversations` (105) com `omni_contact_id` (144), `bot_active`, `assigned_agent_id`, `meta_connection_id`, `external_account_id`, `last_message_at`, `status`, `channel_type` — **todos confirmados** em `105` (idêntico) + `144`. A 150 mapeia `instagram→instagram_dm`, `facebook→facebook_dm`, `whatsapp→whatsapp`, batendo com o `CHECK` da tabela.
- `CREATE OR REPLACE FUNCTION` + `GRANT` → idempotente.
- **Sem callers** no código (apenas docs). Aplica limpo.
- **Nota:** o `meta-webhook-client` faz "busca ou cria conversa" **inline** (query + insert em `client_channel_conversations`), **não** via essa RPC. Logo a 150 fica sem consumo até alguém chamar.

### 2.7 Migration 151 — get_or_create_agency_conversation
- **Depende de:** `omni_conversations` (a `whatsapp_conversations` renomeada pela 143, **presente no C8 Control**), tipos `omni_channel_type`/`omni_conv_status` (104), `omni_contact_identities` (141). A 151 usa `omni_status`, `assigned_agent_id`, `last_message_at`, `meta_connection_id`, `omni_contact_id` — todos criados por 104/143.
- Faz `DROP FUNCTION IF EXISTS` das sobrecargas antigas antes do `CREATE OR REPLACE` → idempotente.
- **Sem callers** no código. Aplica limpo.

### 2.8 Migration 152 — drop legacy FK
- **Depende de:** `omni_conversations.contact_id` com FK `whatsapp_conversations_contact_id_fkey` (nome herdado do rename; FKs preservam o nome original). `DROP CONSTRAINT IF EXISTS` + `ALTER COLUMN contact_id DROP NOT NULL` → totalmente idempotente (no-op se já feito).
- Aplica limpo, sem risco.

### 2.9 Observação sobre a regra `bank-b-schema-sync`
- As 7 migrations portadas são **todas do Banco A** (agência, isolamento por `organization_id`/`client_id`), **não** do Banco B. A regra `bank-b-schema-sync` **não se aplica** a elas. O próprio `CRM/.agents/tasks/omni-impl/plan.md` registra que `bank_b_full_schema.sql` "existe só num worktree e não tem relação com esses objetos". O usuário confirmou que o Banco B não existe mais.
- **Cosmético (opcional):** as 149/150/151/152 gravam versões com prefixo `bank_b_full_schema_vN_...` em `schema_migrations` (ex.: `bank_b_full_schema_v149_channel_simplify`). É rótulo herdado/enganoso — são migrations do Banco A. Recomenda-se renomear para o padrão do nome do arquivo (ex.: `149_omni_contact_channel_type_simplify`) para evitar confusão. **Não afeta a aplicação.**
- `supabase/functions/provision-client-db/index.ts` é **idêntico** nos dois repos (não está entre as 9 diferentes) → sem sync necessário.

---

## 3. Resumo do diff não-migration

| Área | Resultado |
|------|----------|
| `n8n-workflows/` | **Idêntico** — 11 arquivos, mesmo conteúdo. Nenhuma mudança n8n necessária. |
| `supabase/functions/` | **1 só no CRM:** `partner-token-login/index.ts` (par da 128). **9 diferentes:** `client-dashboard-auth`, `lead-form-submit`, `meta-deauth`, `meta-webhook-agency` (par da 138), `meta-webhook-client` (par da 149 — adaptação JSONB), `partner-invite` (par da 128), `send-message`, `track-conversion`, `whatsapp-template-service`. 67 idênticos. 3 dirs CRM-only (`apply-migration-097`, `create-cantinho-user`, `repair-auth-user`) estão **vazios** (sem arquivos). |
| `src/hooks/` | `useContentClients.ts` (**CRM-only**, par da 127); `usePartnerUsers.ts` (**diferente**, par da 128). |
| `src/components/settings/` | `ChatAttendanceSection.tsx` (**CRM-only**, par da 138); `N8nSection.tsx` (**diferente**); `index.ts` (**diferente**). |
| `src/pages/` | `content/ContentClientPage.tsx` + `content/ContentIndexPage.tsx` (**CRM-only**, par da 127); `SettingsPage.tsx` (**diferente**, par da 138); `public-dashboard/OmnichannelInboxPage.tsx` (**C8-only** — quebra com a 149). |
| `package.json` | **Idêntico** (deps iguais). |
| `supabase/config.toml` | **Diferente** — CRM tem bloco extra `[functions.whatsapp-template-service] verify_jwt = false` (C8 não tem). Levar junto ao portar `whatsapp-template-service`. |
| `.agents/` | Apenas docs de planejamento (CRM: omnichannel/attendance/omni-impl; C8: meta/chat). **Não funcionais** — não precisam ser portados, mas os docs CRM descrevem exatamente os clusters de feature destas migrations. |

---

## 4. Plano ordenado de migração (CRM → C8 Control)

Ordem por dependência. Cada item deixa o repo buildável. **Não executar nada aqui** — é apenas o plano.

- [ ] **1. Portar a migration 127 + cluster de código (content_clients).**
      Copiar `migrations/127_content_clients_and_supplier.sql` (manter nº 127) → `c:\automacoes\C8 Control\migrations\`.
      Copiar `src/hooks/useContentClients.ts`, `src/pages/content/ContentClientPage.tsx`, `src/pages/content/ContentIndexPage.tsx` do CRM.
      Verificar imports/rotas em `src` que referenciam essas páginas (ex.: router de `/content`).
      Risco: baixo. Sem conflito de DDL.
      Verificar: `npx tsc -p tsconfig.app.json` (ou `npm run build`) sem erros de tipo nos arquivos portados.

- [ ] **2. Portar a migration 128 + cluster de código (partner invite tokens).**
      Copiar `migrations/128_partner_users_extend.sql` (manter nº 128) → C8 Control.
      Copiar `supabase/functions/partner-token-login/index.ts` (CRM-only) → C8 Control.
      Portar (sobrescrever com a versão CRM) `supabase/functions/partner-invite/index.ts` e `src/hooks/usePartnerUsers.ts` (ambas **diferentes** — revisar o diff antes de sobrescrever para não regredir ajustes C8).
      Risco: a EF `partner-invite` e o hook `usePartnerUsers` divergiram — fazer diff manual e mesclar; o portal `C8 Parceiro` já espera esse fluxo.
      Verificar: `npx tsc -p tsconfig.app.json` + deploy das EFs (`supabase functions deploy partner-token-login` e `partner-invite`).

- [ ] **3. Portar a migration 138 COM FIX do trigger + cluster de código (atendimento).**
      Copiar `migrations/138_omni_agent_sessions_rpc.sql` (manter nº 138) e **aplicar o fix da seção 5** antes de commit.
      Portar `supabase/functions/meta-webhook-agency/index.ts` (diferente — roteamento por canal).
      Portar `src/components/settings/ChatAttendanceSection.tsx` (CRM-only), `N8nSection.tsx` (diferente), `src/pages/SettingsPage.tsx` (diferente), `src/components/settings/index.ts` (diferente) — **diff manual** pois `SettingsPage`/`N8nSection`/`index.ts` divergiram.
      Risco ALTO: trigger em view; `UNIQUE(organization_id)` em `omni_distribution_rules` pode falhar se houver >1 regra por org no DB (verificar estado de dados antes de aplicar).
      Verificar: build TS + rodar a migration numa cópia do DB C8 e confirmar que `omni_agent_sessions` é criada e o trigger fica em `omni_conversations`.

- [ ] **4. Portar a migration 149 COM adaptação de callers (upsert JSONB).**
      Copiar `migrations/149_omni_contact_channel_type_simplify.sql` (manter nº 149).
      Portar `supabase/functions/meta-webhook-client/index.ts` (diferente — versão CRM já lê `.contact_id`).
      **Adaptar manualmente** `src/pages/public-dashboard/OmnichannelInboxPage.tsx` (C8-only) para ler `oid?.contact_id` em vez de tratar `oid` como UUID (linhas ~442 e ~518). Não há versão CRM para copiar.
      Risco ALTO: quebra de contrato UUID→JSONB. Migração de dados one-way.
      Verificar: build TS; testar o webhook-client e o inbox com um evento Meta real (ou mock) confirmando que `omni_contact_id` é resolvido corretamente.

- [ ] **5. Portar a migration 150 (get_or_create_omni_conversation).**
      Copiar `migrations/150_get_or_create_omni_conversation.sql` (manter nº 150). Idempotente. Sem callers ativos hoje.
      Verificar: `CREATE OR REPLACE FUNCTION` aplica sem erro; `SELECT get_or_create_omni_conversation(...)` retorna JSONB válido num teste.

- [ ] **6. Portar a migration 151 (get_or_create_agency_conversation).**
      Copiar `migrations/151_get_or_create_agency_conversation.sql` (manter nº 151). Idempotente (DROP de sobrecargas antigas + CREATE). Sem callers ativos hoje.
      Verificar: aplica sem erro; `SELECT get_or_create_agency_conversation(...)` retorna JSONB válido.

- [ ] **7. Portar a migration 152 (drop legacy FK).**
      Copiar `migrations/152_omni_conversations_drop_legacy_fk.sql` (manter nº 152). Totalmente idempotente.
      Verificar: aplica sem erro (no-op se a FK já não existir).

- [ ] **8. Ajustes de config auxiliares.**
      Adicionar ao `supabase/config.toml` do C8 Control o bloco `[functions.whatsapp-template-service] verify_jwt = false` (junto com a versão CRM da função `whatsapp-template-service`, se portada).
      Opcional/cosmético: renomear as version strings `bank_b_full_schema_vN_*` em 149–152 para o padrão do nome do arquivo (Banco A, não B).

### Sinalização de riscos (consolidada)
1. **138 — trigger em view** (alto): `whatsapp_conversations` é view após 143. Fix obrigatório (seção 5).
2. **138 — `UNIQUE(organization_id)` em `omni_distribution_rules`** (médio, depende de dados): pode falhar se já houver múltiplas regras por org. Verificar/deduplicar antes de aplicar.
3. **149 — quebra de contrato UUID→JSONB** (alto): callers C8 (`meta-webhook-client`, `OmnichannelInboxPage.tsx`) esperam UUID. Portar junto a adaptação. Migração de dados irreversível.
4. **149 — INSERT direto com subtipos legados** (baixo): qualquer código que faça INSERT direto em `omni_contact_identities` com `instagram_dm`/`facebook_dm` passa a falhar o `CHECK`. Toda escrita atual vai pela RPC (que normaliza) → baixo risco, mas auditar.
5. **143 passo 5 × 138** (médio): a 143 (já aplicada no C8) tenta recriar o trigger em `omni_conversations` **assumindo que a função `sync_omni_agent_current_load` existe** (da 138). Como a 138 faltava, esse passo da 143 pode ter falhado ou ter ficado sem efeito no DB C8 — **verificar no DB real** se o trigger existe hoje em `omni_conversations` antes de portar a 138.
6. **Mesclagens de código divergido** (médio): `partner-invite`, `usePartnerUsers.ts`, `N8nSection.tsx`, `SettingsPage.tsx`, `settings/index.ts` **diferem** entre os repos. Não dar `cp` cego — diff manual e mesclar para não regredir ajustes próprios do C8 Control.
7. **Config JWT** (baixo): sem o bloco `verify_jwt=false` em `config.toml`, a função `whatsapp-template-service` (portada) rejeitará chamadas sem JWT do cliente.

---

## 5. Recomendação de numeração + modificações necessárias

### Numeração
**Manter a numeração original de todos os 7 arquivos** (`127`, `128`, `138`, `149`, `150`, `151`, `152`).
- Encaixam na ordem cronológica natural (127/128 antes da 129 que o C8 já tem; 138 antes da 143 que renomeia; 149–152 depois da 148).
- O runner é idempotente e versionado por `INSERT INTO schema_migrations ... ON CONFLICT DO NOTHING`. Para **DB novo** roda 001→152 em ordem (138 cria trigger em `whatsapp_conversations` ainda tabela; 143 renomeia e move o trigger — correto). Para **DB C8 já existente** aplica as 7 como migrations novas (versionadas) — desde que a 138 tenha o fix do trigger.
- A anomalia da 129 **não força renumerar**: 127 < 128 < 129 é válido e 129 é independente. Não há ganho em renumerar 149–152 para "153–156" — só criaria divergência com o histórico CRM e dificultaria rastreabilidade.

### Arquivos que precisam de modificação ANTES de aplicar
- **`138_omni_agent_sessions_rpc.sql`** — obrigatório. Substituir a criação do trigger por uma versão **defensiva** que cria em `omni_conversations` se ela existir, senão em `whatsapp_conversations`:
  ```sql
  DO $$ BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_trigger WHERE tgname = 'trg_sync_omni_agent_load') THEN
      IF EXISTS (SELECT 1 FROM pg_tables WHERE schemaname='public' AND tablename='omni_conversations') THEN
        CREATE TRIGGER trg_sync_omni_agent_load
        AFTER INSERT OR UPDATE OF assigned_agent_id OR DELETE
        ON public.omni_conversations
        FOR EACH ROW EXECUTE FUNCTION public.sync_omni_agent_current_load();
      ELSIF EXISTS (SELECT 1 FROM pg_tables WHERE schemaname='public' AND tablename='whatsapp_conversations') THEN
        CREATE TRIGGER trg_sync_omni_agent_load
        AFTER INSERT OR UPDATE OF assigned_agent_id OR DELETE
        ON public.whatsapp_conversations
        FOR EACH ROW EXECUTE FUNCTION public.sync_omni_agent_current_load();
      END IF;
    END IF;
  END $$;
  ```
  (O guard passa a checar só por `tgname`, sem o `tgrelid` que apontava para a view.) Assim funciona tanto em DB novo (138 antes de 143 → `whatsapp_conversations` é tabela) quanto em DB C8 existente (já pós-143 → `omni_conversations` é a tabela).
  - Recomendado também envolver o `ADD CONSTRAINT UNIQUE (organization_id)` em `omni_distribution_rules` numa guarda que **deduplica** linhas existentes por org (mantém a mais recente) antes de adicionar a constraint — ou, no mínimo, documentar a verificação prévia.
- **`149_omni_contact_channel_type_simplify.sql`** — não precisa mexer no SQL, **mas exige portar/adaptar callers antes de aplicar** (`meta-webhook-client` do CRM + adaptação manual de `OmnichannelInboxPage.tsx` no C8). Sem isso, código existente quebra em runtime.
- **`supabase/config.toml`** (C8) — adicionar o bloco `[functions.whatsapp-template-service] verify_jwt = false` ao portar a função correspondente.
- **Opcional/cosmético (149–152):** renomear as version strings `bank_b_full_schema_vN_*` para o padrão do nome do arquivo (são Banco A).

### Arquivos que NÃO precisam de modificação (aplicam como-está)
- `127`, `128`, `150`, `151`, `152` — idempotentes, sem conflito de DDL com o estado atual do C8 Control. (128/127 ainda exigem portar o cluster de código para a feature funcionar, mas o SQL em si aplica limpo.)

---

## Nota final
Este documento é **análise + plano**. Nada foi copiado, alterado ou aplicado. Os passos 1–8 da seção 4 são a sequência recomendada; os riscos 1–7 da seção 4 e o fix da seção 5 são os pontos que exigem atenção humana antes da execução. Recomenda-se validar a aplicação numa **cópia do DB C8 Control** antes de produção, especialmente a 138 (trigger em view) e a 149 (quebra de contrato JSONB), e confirmar no DB real o estado do passo 5 da migration 143.
