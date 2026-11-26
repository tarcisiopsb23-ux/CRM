# Implementation Plan: Unified Agency/Client Bot Config & RPCs

## Estado atual dos arquivos lidos

### `agency_channel_configs` — NOVA tabela (ainda não existe)
Não existe nenhuma migration criando `agency_channel_configs`. A tabela referenciada em `useMaestriaAgentConfig.ts` e `BotConfigPage.tsx` ainda não foi criada no banco. O hook faz `.from('agency_channel_configs')` e o upsert com `onConflict: 'organization_id,channel_type'` — o que confirma a estrutura esperada.

**Decisão crítica:** `agency_channel_configs` é uma tabela do **Banco A** (agência Maestria), não do Banco B. Isso é confirmado por:
1. Referencia `organizations` e `meta_connections` (tabelas do Banco A)
2. Não aparece no schema inline do `provision-client-db`
3. Não há `bank_b_full_schema.sql` como arquivo standalone — o schema Banco B está embutido como string `BANK_B_FULL_SCHEMA` no `index.ts` do provision-client-db
4. As migrations 162, 164, 165 explicitamente marcam "Banco A only"

**Consequência:** A regra `bank-b-schema-sync` **não se aplica** aqui. Nenhuma alteração nas migrations desta tarefa toca o Banco B. Sem necessidade de atualizar `provision-client-db` ou o schema inline.

### `agent_channel_configs` (migration 154) — lado CLIENTE (Banco A)
- UNIQUE: `(client_id, channel_type)`
- Campos: identidade, personalidade, behaviors, handoff, fora do horário
- Lida por `get_agent_full_context` (migration 153) via `p_client_id`
- Tabela do Banco A; client_id NOT NULL obrigatório

### `get_agent_full_context` (migration 153) — RPC existente
- Lê de `agent_channel_configs` WHERE `client_id = p_client_id AND channel_type = p_channel`
- Constrói system_prompt completo com: identidade, tom, objective, instructions, handoff, nota de canal
- Lê `client_ai_settings` para dados do estabelecimento
- Lê `client_knowledge_faqs`, `client_knowledge_services`, `client_knowledge_policies`
- Não tem equivalente para agência — migration 161 retorna defaults para o lado agência

### `get_agent_status_by_channel` (migration 161) — RPC existente
- Resolve meta_connection → client_id / org_id / side
- Side 'agency': retorna defaults hardcoded (sem tabela de configs)
- Side 'client': lê `agent_configs` (tabela legada, não `agent_channel_configs`)
- **ATENÇÃO:** Não deve ser removida — é usada por código existente. A nova RPC `get_bot_channel_context` (migration 167) a complementa, não substitui.

### `upsert_omni_contact_identity` (migration 164, versão 7 params) — RPC existente
- Retorna UUID puro (versão original migration 141)
- Versão migration 164 retorna JSONB: `{ contact_id, identity_id, channel_type, display_name, username }`
- `omni-conversation/index.ts` usa versão que retorna UUID (`contactData?.contact_id ?? contactData`)

### `upsert_client_contact_identity` (migration 164, versão 8 params) — RPC existente
- Retorna JSONB: `{ contact_id, identity_id, created, channel_type, username, display_name }`
- Normaliza subtipos (instagram_dm → instagram)
- Não tem `side` no retorno

### `get_or_create_omni_conversation` (migration 150) — RPC existente, lado CLIENTE
- Parâmetros: p_omni_contact_id, p_channel_type, p_client_id, p_organization_id, p_meta_connection_id, p_external_account_id, p_bot_active
- Grava em `client_channel_conversations`; retorna `{ conversation_id, status, assigned_agent_id, channel_type, created }`

### `get_or_create_agency_conversation` (migration 151) — RPC existente, lado AGÊNCIA
- Parâmetros: p_omni_contact_id, p_channel_type, p_organization_id, p_meta_connection_id
- Grava em `omni_conversations`; retorna `{ conversation_id, status, assigned_agent_id, channel_type, display_name, username, bot_active, created }`

### `omni-conversation/index.ts` — Edge Function existente
- Diferencia lado pela presença de `client_id` no body
- Lado cliente: chama `upsert_client_contact_identity` + inserta em `client_channel_conversations` diretamente
- Lado agência: chama `upsert_omni_contact_identity` + `get_or_create_agency_conversation`
- Retorna `{ contact_id, conversation_id, status, created, side, handoff_active, assigned_agent_id }`

### `send-message/index.ts` — Edge Function existente
- Diferencia lado por `client_id` no body para escolher tabela de mensagens
- Persiste em `client_channel_messages` (cliente) ou `omni_messages` (agência)
- Retorna `{ success, message_id }` — sem `side`

### `useMaestriaAgentConfig.ts` — Hook existente (CRM)
- Busca `agency_channel_configs` filtrado por `organization_id`
- Upsert com `onConflict: 'organization_id,channel_type'` — constraint que MUDARÁ para `(meta_connection_id, channel_type)` na migration 166
- **IMPACTO:** Precisa atualizar query e upsert para usar `meta_connection_id` como discriminador

### `BotConfigPage.tsx` — Frontend existente (CRM)
- Tabs fixas por tipo de canal (whatsapp, instagram_dm, etc.) — sem noção de conta específica
- Chama `saveChannel` que faz upsert com `organization_id,channel_type`
- **IMPACTO:** Precisa listar meta_connections da agência (client_id IS NULL, status=active) e exibir config por conta+canal

### `meta_connections` (migration 101) — tabela existente
- `client_id` adicionado em migration 117 (referência a clients)
- `client_id IS NULL` = conta da agência; `client_id NOT NULL` = conta de cliente C8
- Campos: provider, instagram_account_id, facebook_page_id, whatsapp_phone_number_id, status, display_name

### Banco B (provision-client-db)
- O schema Banco B é a string `BANK_B_FULL_SCHEMA` embutida em `index.ts` (não existe `bank_b_full_schema.sql` separado)
- Contém apenas tabelas CRM básicas (crm_users, crm_contacts, crm_deals, ai_settings, client_charges, etc.)
- `agency_channel_configs` **não está** e **não deve estar** no Banco B
- Nenhuma migration desta tarefa afeta o Banco B → regra bank-b-schema-sync não dispara

### `agency_knowledge_*` — tabelas sem migration encontrada
O CRM referencia `agency_knowledge_faqs` e `agency_knowledge_policies` em `KnowledgeBasePage.tsx`. A migration 167 (`get_bot_channel_context`) precisa incluir uma leitura condicional dessas tabelas para o lado agência. Como as tabelas podem não existir, usar `EXISTS` guard ou retornar `[]` se a tabela não existir.

---

## Decisões de implementação

### D1: agency_channel_configs fica no Banco A apenas
Confirmado acima. Não toca Banco B nem provision-client-db.

### D2: UNIQUE constraint de agency_channel_configs muda de (org_id, channel_type) para (meta_connection_id, channel_type)
O hook atual usa `onConflict: 'organization_id,channel_type'`. Após a migration 166, o conflict target muda. O hook e a página devem ser atualizados na mesma operação para não quebrar.

### D3: Não criar agency_channel_configs pela primeira vez em uma migration separada — migrar diretamente para o schema final
A tabela não existe ainda, então a migration 166 a cria do zero com o schema final (incluindo `meta_connection_id`). Não há dados a migrar.

### D4: RPCs novas (167, 168, 169) não substituem as existentes
Criar com `CREATE OR REPLACE`. As RPCs antigas (`get_agent_full_context`, `get_or_create_omni_conversation`, etc.) continuam funcionando inalteradas para código existente.

### D5: get_bot_channel_context lê agency_channel_configs por meta_connection_id, não por organization_id+channel
A RPC recebe `p_connection_id` e `p_channel`. Resolve `connection.client_id` → branch cliente ou agência.

### D6: agency_knowledge_* — guard defensivo
A migration 167 usa `IF EXISTS (SELECT 1 FROM information_schema.tables WHERE table_name = 'agency_knowledge_faqs')` antes de fazer JOIN. Se a tabela não existir, retorna `[]` para faqs/policies.

### D7: get_or_create_unified_contact retorna JSONB completo com side
Baseado em `upsert_client_contact_identity` (migration 164 — 8 params) para cliente e `upsert_omni_contact_identity` (migration 164 — 7 params) para agência, adicionando `side` ao retorno.

### D8: omni-conversation não é "simplificado" quebrando compatibilidade
A Edge Function já funciona. As novas RPCs (168/169) são adicionadas ao banco. A Edge Function pode opcionalmente ser refatorada para usar `get_or_create_unified_contact` + `get_or_create_unified_conversation`, mas só se não quebrar o contrato de retorno existente. Manter o body e response inalterados; apenas adicionar `side` explícito se já não estiver presente (já está).

### D9: BotConfigPage — nova estrutura de seleção de conta
Adicionar um `Select` de meta_connections da agência antes das tabs de canal. Ao selecionar uma conta, o `meta_connection_id` é passado para queries e upserts. Enquanto nenhuma conta está selecionada, a UI mostra estado vazio pedindo para selecionar uma conta.

### D10: useMaestriaAgentConfig recebe meta_connection_id como parâmetro
O hook passa a aceitar `metaConnectionId: string | null` e filtrar por ele. Quando null, retorna array vazio para evitar queries inválidas.

---

## Sequência de implementação

### Item 1 — Migration 166: Criar agency_channel_configs (Banco A)

**O que fazer:** Criar a tabela `agency_channel_configs` no Banco A com a estrutura definitiva (vinculada a `meta_connection_id`), incluindo RLS e trigger de updated_at.

**Arquivo a criar:** `c:\automacoes\C8 Control\migrations\166_agency_channel_configs.sql`

**Conteúdo:**
```sql
-- Migration 166: Tabela agency_channel_configs (Banco A)
-- Config completa e independente do agente por conta Meta + canal.
-- Vinculada a meta_connection_id (conta específica da agência ou cliente).
-- Uma linha por (meta_connection_id, channel_type).
-- Banco A ONLY — não afeta Banco B.

CREATE TABLE IF NOT EXISTS public.agency_channel_configs (
  id                  UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id     UUID        NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  meta_connection_id  UUID        NOT NULL REFERENCES public.meta_connections(id) ON DELETE CASCADE,

  channel_type        TEXT        NOT NULL
                      CHECK (channel_type IN (
                        'whatsapp',
                        'instagram_dm', 'instagram_comment',
                        'facebook_dm',  'facebook_comment'
                      )),

  is_enabled          BOOLEAN     NOT NULL DEFAULT true,

  -- Identidade
  agent_name          TEXT        NOT NULL DEFAULT 'Assistente',
  agent_role          TEXT        NOT NULL DEFAULT 'Atendimento ao cliente',
  agent_description   TEXT,

  -- Personalidade
  tone                TEXT        NOT NULL DEFAULT 'amigavel'
                      CHECK (tone IN ('amigavel','profissional','descontraido','tecnico')),
  formality           INTEGER     NOT NULL DEFAULT 3 CHECK (formality BETWEEN 1 AND 5),
  use_emojis          BOOLEAN     NOT NULL DEFAULT false,
  response_length     TEXT        NOT NULL DEFAULT 'medio'
                      CHECK (response_length IN ('curto','medio','longo')),

  -- Objetivo e instruções
  objective           TEXT        NOT NULL DEFAULT 'atendimento'
                      CHECK (objective IN (
                        'atendimento','qualificacao','vendas',
                        'agendamento','suporte','personalizado'
                      )),
  instructions        TEXT,

  -- Behaviors
  behavior_use_knowledge    BOOLEAN NOT NULL DEFAULT true,
  behavior_collect_data     BOOLEAN NOT NULL DEFAULT true,
  behavior_create_opportunity BOOLEAN NOT NULL DEFAULT false,
  behavior_handoff          BOOLEAN NOT NULL DEFAULT true,

  -- Handoff
  handoff_keywords    TEXT[]      DEFAULT '{}',
  handoff_after_mins  INTEGER     DEFAULT NULL,

  -- Fora do horário
  respond_outside_hours BOOLEAN   NOT NULL DEFAULT false,
  outside_hours_message TEXT,

  -- Timestamps
  created_at          TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at          TIMESTAMPTZ NOT NULL DEFAULT now(),

  UNIQUE (meta_connection_id, channel_type)
);

CREATE INDEX IF NOT EXISTS idx_acc_meta_conn
  ON public.agency_channel_configs(meta_connection_id);
CREATE INDEX IF NOT EXISTS idx_acc_org
  ON public.agency_channel_configs(organization_id);
CREATE INDEX IF NOT EXISTS idx_acc_meta_conn_chan
  ON public.agency_channel_configs(meta_connection_id, channel_type);

DROP TRIGGER IF EXISTS trg_acc_updated_at ON public.agency_channel_configs;
CREATE TRIGGER trg_acc_updated_at
  BEFORE UPDATE ON public.agency_channel_configs
  FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();

ALTER TABLE public.agency_channel_configs ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "acc_agency_auth" ON public.agency_channel_configs;
CREATE POLICY "acc_agency_auth" ON public.agency_channel_configs
  FOR ALL TO authenticated
  USING  (organization_id = get_user_organization_id())
  WITH CHECK (organization_id = get_user_organization_id());

GRANT SELECT, INSERT, UPDATE, DELETE ON public.agency_channel_configs TO authenticated;
GRANT ALL ON public.agency_channel_configs TO service_role;

INSERT INTO public.schema_migrations (version)
VALUES ('166_agency_channel_configs')
ON CONFLICT (version) DO NOTHING;
```

**Verificar:** Aplicar migration no Supabase do Banco A e confirmar que `SELECT * FROM public.agency_channel_configs LIMIT 1` funciona sem erro.

---

### Item 2 — Migration 167: RPC get_bot_channel_context

**O que fazer:** Criar RPC unificada que recebe `p_connection_id` + `p_channel`, resolve se é cliente ou agência, e retorna system_prompt completo + contexto do bot. Para cliente, replica a lógica de `get_agent_full_context` (migration 153). Para agência, lê de `agency_channel_configs` e `agency_knowledge_*` (com guard defensivo).

**Arquivo a criar:** `c:\automacoes\C8 Control\migrations\167_get_bot_channel_context.sql`

**Lógica detalhada:**
1. `SELECT client_id, organization_id INTO v_client_id, v_org_id FROM meta_connections WHERE id = p_connection_id`
2. Se `v_client_id IS NOT NULL` → lado cliente
   - Lê `agent_channel_configs` WHERE `client_id = v_client_id AND channel_type = p_channel`
   - Se `is_enabled = false` → retorna `{ side: 'client', bot_active: false }`
   - Lê `client_ai_settings`, `client_ai_notices`, `client_knowledge_faqs`, `client_knowledge_services`, `client_knowledge_policies`
   - Constrói system_prompt idêntico a migration 153 (copiar lógica)
   - Retorna: `{ side: 'client', system_prompt, system_message, behaviors, handoff, tools_context, meta: { client_id, organization_id, channel, bot_active, connection_id } }`
3. Se `v_client_id IS NULL` → lado agência
   - Lê `agency_channel_configs` WHERE `meta_connection_id = p_connection_id AND channel_type = p_channel`
   - Se `is_enabled = false` → retorna `{ side: 'agency', bot_active: false }`
   - Lê `agency_knowledge_faqs`, `agency_knowledge_policies` com guard `IF EXISTS`
   - Constrói system_prompt com mesma estrutura (sem dados de estabelecimento — agência não tem `client_ai_settings`)
   - Retorna: `{ side: 'agency', system_prompt, system_message, behaviors, handoff, tools_context, meta: { organization_id, channel, bot_active, connection_id } }`

**Nota importante:** A lógica de construção do system_prompt é idêntica para ambos os lados (mesma estrutura de campos em `agent_channel_configs` e `agency_channel_configs`). A diferença é a fonte da base de conhecimento e a presença/ausência de `client_ai_settings`.

**Arquivo a criar:** `c:\automacoes\C8 Control\migrations\167_get_bot_channel_context.sql`

**Verificar:** Aplicar migration e chamar:
```sql
SELECT public.get_bot_channel_context('<connection_id_valido>', 'whatsapp');
```
Resultado deve conter `side`, `system_prompt`, `behaviors`.

---

### Item 3 — Migration 168: RPC get_or_create_unified_contact

**O que fazer:** Criar RPC que unifica `upsert_client_contact_identity` e `upsert_omni_contact_identity` em uma única chamada. Recebe `p_connection_id` (ao invés de `client_id`/`org_id`), resolve o lado internamente.

**Arquivo a criar:** `c:\automacoes\C8 Control\migrations\168_get_or_create_unified_contact.sql`

**Assinatura:**
```sql
CREATE OR REPLACE FUNCTION public.get_or_create_unified_contact(
  p_connection_id    UUID,
  p_channel_type     TEXT,
  p_external_user_id TEXT,
  p_display_name     TEXT DEFAULT NULL,
  p_username         TEXT DEFAULT NULL,
  p_profile_pic_url  TEXT DEFAULT NULL
) RETURNS JSONB
```

**Lógica:**
1. SELECT `client_id, organization_id` FROM `meta_connections` WHERE `id = p_connection_id`
2. Se `client_id IS NOT NULL` → chama `upsert_client_contact_identity(client_id, org_id, channel, external_user_id, display_name, username, profile_pic_url, NULL)` → agrega `side: 'client'`
3. Se `client_id IS NULL` → chama `upsert_omni_contact_identity(org_id, channel, external_user_id, display_name, username, profile_pic_url, NULL)` → agrega `side: 'agency'`
4. Retorna: `{ contact_id, identity_id, created, side, channel_type }`

**Verificar:** Aplicar migration e chamar a RPC com um connection_id real.

---

### Item 4 — Migration 169: RPC get_or_create_unified_conversation

**O que fazer:** Criar RPC que unifica `get_or_create_omni_conversation` e `get_or_create_agency_conversation`. Recebe `p_connection_id`, `p_channel_type`, `p_contact_id`.

**Arquivo a criar:** `c:\automacoes\C8 Control\migrations\169_get_or_create_unified_conversation.sql`

**Assinatura:**
```sql
CREATE OR REPLACE FUNCTION public.get_or_create_unified_conversation(
  p_connection_id UUID,
  p_channel_type  TEXT,
  p_contact_id    UUID,
  p_bot_active    BOOLEAN DEFAULT true
) RETURNS JSONB
```

**Lógica:**
1. SELECT `client_id, organization_id` FROM `meta_connections` WHERE `id = p_connection_id`
2. Se `client_id IS NOT NULL`:
   - Normaliza channel para valor armazenado (instagram → instagram_dm)
   - Busca conversa ativa em `client_channel_conversations`
   - Se não achar, inserta nova
   - Retorna `{ conversation_id, status, assigned_agent_id, handoff_active, created, side: 'client' }`
3. Se `client_id IS NULL`:
   - Chama `get_or_create_agency_conversation(p_contact_id, p_channel_type, v_org_id, p_connection_id)` (migration 151)
   - Agrega `side: 'agency'`
   - Retorna `{ conversation_id, status, assigned_agent_id, handoff_active, created, side: 'agency' }`

**Verificar:** Aplicar migration e chamar com connection_id válido.

---

### Item 5 — Atualizar useMaestriaAgentConfig.ts

**O que fazer:** Alterar o hook para aceitar `metaConnectionId: string | null` como parâmetro. Filtrar por `meta_connection_id` em vez de apenas `organization_id`. Atualizar o `onConflict` do upsert para `meta_connection_id,channel_type`.

**Arquivo a modificar:** `c:\automacoes\CRM\src\hooks\useMaestriaAgentConfig.ts`

**Mudanças específicas:**

1. Adicionar `meta_connection_id: string` ao tipo `AgencyChannelConfig`
2. Adicionar `metaConnectionId?: string | null` ao parâmetro do hook
3. Alterar a query:
   ```ts
   queryKey: ['agency_channel_configs', organizationId, metaConnectionId],
   queryFn: async () => {
     if (!metaConnectionId) return [];
     const { data, error } = await supabase
       .from('agency_channel_configs')
       .select('*')
       .eq('organization_id', organizationId!)
       .eq('meta_connection_id', metaConnectionId);
     ...
   },
   enabled: !!organizationId && !!metaConnectionId,
   ```
4. Alterar mutation `saveChannel` para incluir `meta_connection_id` no payload:
   ```ts
   .upsert(
     { ...input, organization_id: organizationId, meta_connection_id: metaConnectionId },
     { onConflict: 'meta_connection_id,channel_type' }
   )
   ```
5. Adicionar `metaConnectionId` ao tipo `AgencyChannelConfigInput` (obrigatório quando salvar)

**Verificar:** `npx tsc --noEmit` no diretório `c:\automacoes\CRM` sem novos erros TypeScript.

---

### Item 6 — Atualizar BotConfigPage.tsx

**O que fazer:** Adicionar seleção de conta Meta antes das tabs de canal. Buscar `meta_connections` da agência (`client_id IS NULL`, `status = 'active'`). Ao selecionar conta, carregar e salvar configs para aquela conta específica.

**Arquivo a modificar:** `c:\automacoes\CRM\src\pages\maestria\BotConfigPage.tsx`

**Mudanças específicas:**

1. Importar `useMetaConnections` de `@/hooks/useMetaConnections`
2. Adicionar estado `selectedConnectionId: string | null` (default: null)
3. Na query de `useMetaConnections`, filtrar conexões sem `client_id` (agência):
   ```ts
   const { connections } = useMetaConnections();
   const agencyConnections = connections.filter(c => !c.client_id && c.status === 'active');
   ```
4. Passar `metaConnectionId={selectedConnectionId}` para `useMaestriaAgentConfig`
5. Adicionar UI acima das tabs: um `Select` listando `agencyConnections` por `display_name || provider`, sem seleção inicial
6. Quando `selectedConnectionId` muda, resetar `loaded = false` para recarregar configs do servidor
7. Quando nenhuma conta está selecionada, mostrar placeholder "Selecione uma conta para configurar o bot"
8. Quando não há conexões, mostrar "Nenhuma conexão ativa encontrada. Configure suas contas Meta primeiro."
9. Ajustar `handleSave` para passar `meta_connection_id: selectedConnectionId` no payload do `saveChannel`
10. O label da aba deve mostrar provider da conexão selecionada (ex: "Instagram — @handle")

**Verificar:** `npx tsc --noEmit` sem erros. Verificação visual: selecionar conta → tabs de canal carregam configurações salvas.

---

### Item 7 — Atualizar send-message/index.ts: adicionar side no retorno

**O que fazer:** Adicionar campo `side: 'client' | 'agency'` na resposta de sucesso, derivado da presença de `client_id` no body.

**Arquivo a modificar:** `c:\automacoes\C8 Control\supabase\functions\send-message\index.ts`

**Mudanças específicas:**
- Na linha `return json({ success: true, message_id: messageId })`, mudar para:
  ```ts
  return json({ success: true, message_id: messageId, side: client_id ? 'client' : 'agency' });
  ```
- Verificar que o campo `client_id` está no destructuring do body (já está)

**Verificar:** Fazer POST de teste para a Edge Function e confirmar que o campo `side` aparece na resposta.

---

### Item 8 — Documentação: Atualizar comentário do omni-conversation/index.ts

**O que fazer:** Atualizar o JSDoc no topo do arquivo para documentar as novas RPCs disponíveis. Não alterar lógica de negócio (a Edge Function já funciona corretamente e retorna `side`).

**Arquivo a modificar:** `c:\automacoes\C8 Control\supabase\functions\omni-conversation\index.ts`

**Mudanças específicas:**
- Adicionar ao JSDoc: nota de que `get_or_create_unified_contact` (migration 168) e `get_or_create_unified_conversation` (migration 169) estão disponíveis como alternativas para uso direto via SQL quando não é necessário passar pelo Edge Function.
- Opcionalmente: refatorar `handleClient` e `handleAgency` para usar as novas RPCs unificadas como chamadas RPC ao invés de código duplicado, desde que não altere o contrato de resposta.

**Verificar:** Edge Function continua respondendo corretamente após deploy.

---

## Riscos e bloqueios identificados

### R1: agency_knowledge_* pode não existir
O `KnowledgeBasePage.tsx` referencia `agency_knowledge_faqs` e `agency_knowledge_policies`, mas não há migration criando essas tabelas. A migration 167 deve usar guard defensivo:
```sql
IF EXISTS (SELECT 1 FROM information_schema.tables 
  WHERE table_schema = 'public' AND table_name = 'agency_knowledge_faqs') THEN
  -- ler faqs
END IF;
```
Isso evita erro em banco que não tem a migration de agency_knowledge aplicada.

### R2: `update_updated_at_column()` deve existir no banco
A tabela `agent_channel_configs` (migration 154) já usa essa função. Confirmado que existe no banco A. A migration 166 pode referenciá-la sem problema.

### R3: omni_conversations usa ENUM omni_channel_type e omni_conv_status
A migration 169, ao criar conversas no lado agência, precisa fazer cast explícito: `v_channel_stored::omni_channel_type` e `'open'::omni_conv_status`. Confirmar que esses tipos existem (migration 104 os cria).

### R4: client_channel_conversations.omni_contact_id aponta para client_channel_contacts (após migration 160)
A migration 169, ao criar conversa de cliente, deve usar o `contact_id` retornado de `upsert_client_contact_identity` que é um `client_channel_contacts.id`, não `omni_contacts.id`. Respeitar a FK correta.

### R5: Upsert no hook com onConflict muda de string — verificar que Supabase suporta
O Supabase client aceita `onConflict: 'meta_connection_id,channel_type'` (string com vírgula) para UNIQUE constraint composta. Isso é suportado desde supabase-js v2. Confirmar que o projeto usa supabase-js v2 (confirmado pelo uso de `createClient` de `@supabase/supabase-js@2` nas Edge Functions).

### R6: BotConfigPage — reload de configs ao trocar conta
Quando `selectedConnectionId` muda, o estado `loaded` deve ser resetado para false para forçar reload. Cuidado para não criar loop infinito no useEffect. Usar `key={selectedConnectionId}` no componente filho ou resetar `loaded` no handler de mudança de conexão.

### R7: Banco B — confirmar que nenhuma tabela nova desta tarefa é do Banco B
Confirmado durante análise:
- `agency_channel_configs` → Banco A (referencia organizations, meta_connections)
- RPCs 167–169 → Banco A (leem de tabelas do Banco A)
- Edge Functions → deploy no Banco A (supabase/functions)
- Frontend CRM → Banco A (usa supabase do Banco A via `@/lib/supabase`)
→ Regra bank-b-schema-sync não é disparada por nenhum item desta tarefa.

---

## Sequência final de arquivos a criar/alterar

| # | Ação | Arquivo |
|---|------|---------|
| 1 | CRIAR | `migrations/166_agency_channel_configs.sql` |
| 2 | CRIAR | `migrations/167_get_bot_channel_context.sql` |
| 3 | CRIAR | `migrations/168_get_or_create_unified_contact.sql` |
| 4 | CRIAR | `migrations/169_get_or_create_unified_conversation.sql` |
| 5 | ALTERAR | `CRM/src/hooks/useMaestriaAgentConfig.ts` |
| 6 | ALTERAR | `CRM/src/pages/maestria/BotConfigPage.tsx` |
| 7 | ALTERAR | `supabase/functions/send-message/index.ts` |
| 8 | ALTERAR (opcional) | `supabase/functions/omni-conversation/index.ts` |

Itens 1–4 são independentes entre si (novas migrations, não há dependências cruzadas entre elas).
Itens 5 e 6 dependem do item 1 (a tabela precisa existir no banco antes do frontend funcionar).
Item 7 é independente (só adiciona um campo ao retorno).
Item 8 é opcional e independente.
