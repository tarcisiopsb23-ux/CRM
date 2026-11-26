# Revisão de Design: Chatbot Flow Builder

**Documento revisado:** `chatbot-flow-builder-design.md`  
**Revisor:** Design Review Agent  
**Data:** 2025  
**Veredicto:** CHANGES_REQUESTED

---

## Resumo executivo

O design é sólido em sua estrutura geral — schema React Flow–compatible, loop guard, fallback n8n em erros e RLS com grants estão presentes. Porém, existem **3 findings HIGH** e **6 findings MEDIUM** que precisam ser resolvidos antes da implementação.

Os problemas mais graves são: (1) o algoritmo de resolução de `contact_id` no router usa `contact.external_id` como se fosse coluna de `omni_contacts`, quando na realidade o identificador externo vive em `omni_contact_identities.external_user_id`; (2) a `contact_flow_state.channel` usa o CHECK com 5 subtipos, mas a tabela `omni_contact_identities` (após a migration 149) armazena apenas 3 canais canônicos — gerando uma inconsistência estrutural que quebraria lookups; (3) `send_list` aparece na response shape da Seção 3 mas não tem nó correspondente na Seção 1 (fora dos 8 tipos definidos), sem motor de execução descrito.

---

## Seção 1 — Schema JSON

### Finding 1 — HIGH: `send_list` na response shape sem nó correspondente

**Onde:** Seção 3.2 (response shape, `actions[]`) e Seção 5.4/5.5.  
**Problema:** O tipo de action `send_list` aparece no exemplo de response e no mapeamento Meta API, mas **não existe nenhum nó do tipo `send_list` nos 8 tipos definidos na Seção 1.3**. O motor (Seção 4.2) não tem lógica de execução para ele. O implementador não saberá como e quando este action é gerado, pois não há nó de origem correspondente.  
**Correção concreta:**  
- **Opção A (preferida):** Adicionar o tipo de nó `send_list` à Seção 1.3 com campos `data` documentados:
  ```json
  {
    "text": "Escolha uma opção:",
    "button_label": "Ver opções",
    "sections": [
      {
        "title": "Serviços",
        "rows": [{ "id": "row_0", "title": "Corte", "description": "R$ 30" }]
      }
    ],
    "wait_for_reply": true
  }
  ```
  E adicionar a lógica de execução na Seção 4.2.  
- **Opção B:** Remover `send_list` das Seções 3 e 5 e esclarecer que é Fase 2.

---

### Finding 2 — MEDIUM: Campo `scope` redundante em `data` do nó `trigger_keyword`

**Onde:** Seção 1.3, tipo `trigger_keyword`, campo `scope`.  
**Problema:** O design diz que `scope` no `data` do nó é "herdado do fluxo pai; aqui apenas documentado". Mas não especifica se o motor deve validar que o `scope` do nó bate com o `scope` da tabela `chatbot_flows`, nem o que acontece se não batir. Isso cria ambiguidade: o implementador pode ignorar o campo, validá-lo, ou usá-lo independentemente.  
**Correção concreta:** Uma das duas:  
- Remover o campo `scope` do `data.trigger_keyword` e afirmar explicitamente que o escopo é determinado apenas pela coluna `chatbot_flows.scope`.  
- Ou manter e declarar: "O motor ignora `data.scope`; a resolução de escopo usa apenas `chatbot_flows.scope`. O campo é exibido no builder visual para informação."

---

### Finding 3 — NIT: Aresta de `go_to_flow` com `input_message` vazia — inconsistência com o fluxo real

**Onde:** Seção 1.3, tipo `go_to_flow`.  
**Problema:** O design diz "inicia novo fluxo a partir do nó `trigger_keyword` do destino com `input_message` vazia." Mas no motor (Seção 4.2, `go_to_flow`) a execução pula o trigger e começa no próximo nó. Isso está correto — mas a frase "inicia a partir do nó `trigger_keyword`" na Seção 1.3 é imprecisa e contradiz a Seção 4.2. Ambiguidade menor.  
**Correção:** Na Seção 1.3, mudar para "O motor pula o nó `trigger_keyword` do fluxo destino e começa no primeiro nó conectado a ele."

---

## Seção 2 — Modelo de dados

### Finding 4 — HIGH: `contact_flow_state.channel` CHECK incompatível com `omni_contact_identities.channel_type`

**Onde:** Seção 2c (Migration 157), definição de `contact_flow_state.channel`.  
**Problema verificado no código:** A migration 149 (`149_omni_contact_channel_type_simplify.sql`) alterou `omni_contact_identities.channel_type` para aceitar apenas 3 valores canônicos: `'whatsapp'`, `'instagram'`, `'facebook'`. O `upsert_omni_contact_identity` normaliza automaticamente `instagram_dm`, `instagram_comment` → `instagram`.

O design define `contact_flow_state.channel` com CHECK de 5 valores (`whatsapp`, `instagram_dm`, `instagram_comment`, `facebook_dm`, `facebook_comment`). Isso cria uma bifurcação: no router, ao buscar um contato por `(client_id, external_id, channel)` você cruzaria o campo de 5 subtipos com uma tabela de identidades que só tem 3. Além disso, a unique index em `contact_flow_state` ficaria semanticamente errada: o mesmo contato de Instagram DM e Instagram Comment seria tratado como usuários diferentes, mas ambos teriam o mesmo `contact_id`.

**Decisão necessária (uma das duas opções):**  
- **Opção A:** Mudar `contact_flow_state.channel` para CHECK `('whatsapp', 'instagram', 'facebook')` (3 canais canônicos). Benefício: alinhado com o modelo de contato existente; o contato tem um único estado por canal, não por subtipo. O roteamento por `instagram_dm` vs `instagram_comment` continua sendo feito na resolução de fluxo (via `chatbot_flows.channel_type`), não no estado de sessão.  
- **Opção B:** Manter os 5 subtipos em `contact_flow_state.channel` mas adicionar ao design a lógica de normalização no router (quando buscar `contact_id` em `omni_contact_identities`, usar canal canônico; quando salvar em `contact_flow_state`, usar subtipo do evento).

Nota: `chatbot_flows.channel_type` pode continuar com 5 subtipos — é correto que um fluxo seja específico para `instagram_comment` vs `instagram_dm`. O problema é apenas a tabela de estado de sessão.

---

### Finding 5 — HIGH: Router usa `omni_contacts.external_id` que não existe

**Onde:** Seção 3.3, passo 3a.  
**Problema verificado no código:** O algoritmo descreve "Busca em `omni_contacts` por `(client_id, external_id, channel)`". Mas `omni_contacts` **não tem coluna `external_id`** — o identificador externo está em `omni_contact_identities.external_user_id` (migration 141/149). O request shape (Seção 3.1) usa `contact.external_id` como campo, que é mapeado da Meta API, mas o lookup no banco precisa ser via `omni_contact_identities`, não diretamente em `omni_contacts`.  
**Correção concreta:** Substituir o passo 3a da Seção 3.3 por:

```
a. Resolve o contact_id:
   - Chama upsert_omni_contact_identity(
       p_organization_id = organization_id,
       p_channel_type    = canal_canonico(channel),  -- whatsapp/instagram/facebook
       p_external_user_id = contact.external_id,
       p_display_name    = contact.name
     )
   - Obtém contact_id do retorno JSONB.
```

Onde `canal_canonico()` mapeia `instagram_dm`/`instagram_comment` → `instagram` e `facebook_dm`/`facebook_comment` → `facebook`.

---

### Finding 6 — MEDIUM: Migration 155 — sem grant de execute nas RPCs documentadas na Seção 2d

**Onde:** Seção 2d (RPCs `resolve_bot_strategy`, `get_active_flow_state`, `upsert_flow_state`, `expire_flow_states`).  
**Problema:** As 4 RPCs são descritas com assinatura completa, mas nenhuma tem `GRANT EXECUTE` documentado. O padrão do projeto (verificado nas migrations 136, 146, 149, 150, 154) é sempre incluir `GRANT EXECUTE ... TO authenticated, anon, service_role` (ou subconjunto) após cada função. O design menciona "chamada pelo service_role" para algumas e "não exposta ao authenticated" para outras, mas não especifica o grant SQL.  
**Correção concreta:** Para cada RPC, adicionar o grant correspondente:
```sql
-- resolve_bot_strategy: só service_role (motor interno)
GRANT EXECUTE ON FUNCTION public.resolve_bot_strategy(UUID, TEXT) TO service_role;

-- get_active_flow_state: service_role (motor) + authenticated (monitoramento)
GRANT EXECUTE ON FUNCTION public.get_active_flow_state(UUID, UUID, TEXT)
  TO authenticated, service_role;

-- upsert_flow_state: só service_role
GRANT EXECUTE ON FUNCTION public.upsert_flow_state(UUID,UUID,UUID,UUID,UUID,TEXT,JSONB,TEXT,TEXT,TIMESTAMPTZ)
  TO service_role;

-- expire_flow_states: só service_role
GRANT EXECUTE ON FUNCTION public.expire_flow_states() TO service_role;
```

---

### Finding 7 — MEDIUM: Unique index parcial em `chatbot_flows` descrita fora da DDL principal

**Onde:** Seção 2a — após o bloco DDL principal, há um parágrafo dizendo "Ambas as constraints são adicionadas na DDL completa da migration (omitidas acima para clareza, mas obrigatórias na implementação)".  
**Problema:** O design documenta explicitamente que os unique indexes `uq_cf_active_general` e `uq_cf_active_channel` são **obrigatórios** para garantir no máximo 1 fluxo ativo por escopo, mas os omite do DDL principal. Isso é um risco de implementação — o implementador pode esquecer ou não notar a nota fora do bloco.  
**Correção:** Incluir os dois `CREATE UNIQUE INDEX IF NOT EXISTS` diretamente na DDL da migration 156, não como nota separada. O bloco SQL deve ser o artefato completo e executável.

---

### Finding 8 — MEDIUM: `upsert_flow_state` — semântica do `ON CONFLICT` com `p_id IS NULL` não funciona

**Onde:** Seção 2d, RPC `upsert_flow_state`.  
**Problema:** O design descreve "Usa `INSERT ... ON CONFLICT (id) DO UPDATE`. Quando `p_id IS NULL`, insere e retorna o novo `id`." Um `INSERT ... ON CONFLICT (id)` com `p_id IS NULL` nunca aciona o `ON CONFLICT` porque `NULL` não conflita em índices únicos de PostgreSQL (`NULL != NULL`). Isso funcionaria para inserts novos, mas para updates de registros existentes precisaria de `ON CONFLICT (id)` com um `id` não-nulo. A semântica de "se `p_id IS NULL`, insert; senão, update" não pode ser implementada com um único `INSERT ... ON CONFLICT (id)`.  
**Correção concreta:** Mudar para lógica explícita:
```sql
IF p_id IS NULL THEN
  INSERT INTO contact_flow_state (...) VALUES (...) RETURNING id INTO v_id;
ELSE
  UPDATE contact_flow_state SET ... WHERE id = p_id RETURNING id INTO v_id;
END IF;
RETURN v_id;
```
Ou usar `INSERT ... ON CONFLICT (client_id, contact_id, channel) WHERE status IN ('running','waiting') DO UPDATE SET ...` aproveitando o índice único parcial existente.

---

## Seção 3 — Contrato bot-router

### Finding 9 — MEDIUM: Algoritmo de resolução não descreve como obter `organization_id` no lookup de `agent_configs`

**Onde:** Seção 2d, RPC `resolve_bot_strategy` e Seção 3.3 passo 2.  
**Problema:** A RPC `resolve_bot_strategy(p_client_id, p_channel)` busca em `agent_configs WHERE client_id = p_client_id`. Mas na migration 106, `agent_configs` tem `organization_id` também — e os lookups geralmente usam `(organization_id, client_id)` para evitar cross-tenant. Buscar só por `client_id` funciona se o `client_id` é globalmente único (o que é o caso por ser UUID), mas não segue o padrão do projeto. Além disso, o request do n8n inclui `organization_id` mas `resolve_bot_strategy` não recebe esse parâmetro.  
**Correção:** Adicionar `p_organization_id UUID` como parâmetro de `resolve_bot_strategy` e usar `WHERE client_id = p_client_id AND organization_id = p_organization_id` no lookup. Isso é consistente com o padrão de todas as outras RPCs do projeto.

---

## Seção 4 — Motor

Nenhum finding HIGH ou MEDIUM. Loop guard (MAX_HOPS=50) presente. Todos os 8 tipos têm lógica de execução. TTL padrão de 24h definido em `default_timeout_hours` (Seção 2a) e `expires_at` default na tabela. Retomada de estado descrita para `send_buttons` e `question`. Tratamento de erros documentado na tabela 4.5.

### Finding 10 — NIT: Profundidade máxima de `go_to_flow` (5 níveis) sem contador passado para `executeFlow`

**Onde:** Seção 4.2, `go_to_flow`.  
**Problema:** O design menciona "Profundidade máxima de `go_to_flow` encadeado: 5 níveis. Controlado por contador de profundidade passado recursivamente." Mas a assinatura de `executeFlow` (Seção 4.1) **não inclui esse parâmetro de profundidade**. O implementador precisará adicionar o parâmetro sem uma especificação de como ele é passado.  
**Correção:** Adicionar `depth: number = 0` à assinatura de `executeFlow` e especificar que `go_to_flow` chama `executeFlow(..., depth + 1)` e retorna imediatamente (ações vazias) se `depth >= 5`.

---

## Seção 5 — n8n Wiring

Nenhum finding HIGH ou MEDIUM. Payload exato documentado. Os 4 action types têm mapeamento Meta API. Fluxo humanizado fica inalterado na branch `false`. Tratamento de erro HTTP configurado como "On Error: Continue".

### Finding 11 — NIT: Mapeamento `send_buttons` para Instagram/Facebook ausente

**Onde:** Seção 5.5 e nota ao final.  
**Problema:** O design menciona que para Instagram/Facebook o formato difere e "na Fase 1 o foco é WhatsApp; os outros canais usam apenas `send_text`". Isso implica que se um fluxo com `send_buttons` for ativado para canal `instagram_dm`, o n8n enviaria a interatividade para um endpoint que não aceita esse formato. Não há validação nem fallback especificado.  
**Correção:** Adicionar uma nota na Seção 5 ou no motor: "Nós `send_buttons` e `send_list` em fluxos com `scope='channel'` e `channel_type` não-WhatsApp devem ser tratados como `send_text` na Fase 1 (descarta os botões, envia apenas o `text`)." Ou: "O builder deve impedir ativar fluxos com `send_buttons` em canais não-WhatsApp na Fase 1."

---

## Seção 6 — Fase 1 de Implementação

A sequência está ordenada e executável. O fluxo de teste do Passo 5 usa o JSON da Seção 1.6. Porém:

### Finding 12 — NIT: Passo 3 agrupa tabela + 4 RPCs em um único arquivo

**Onde:** Seção 6, Passo 3.  
**Problema:** A migration 157 incluiria `CREATE TABLE contact_flow_state` + 4 `CREATE OR REPLACE FUNCTION`. É uma decisão válida, mas o design não menciona que se a migration falhar no meio (ex: tabela criada mas RPCs com erro de sintaxe), o estado do banco fica parcialmente migrado. Dado que as funções referem `contact_flow_state`, a ordem interna da migration importa.  
**Correção:** Adicionar ao Passo 3 a nota: "As 4 RPCs devem vir após o `CREATE TABLE` dentro da mesma migration. Ordem obrigatória: tabela → índices → RLS → grants → funções → INSERT schema_migrations."

---

## Seções ausentes

Nenhuma seção está completamente ausente. Todas as 6 seções estão presentes.

---

## Assumptions Verificadas ✅

| Assunção | Verificação |
|---|---|
| `update_updated_at_column()` existe no banco | ✅ Confirmado em `003_marketing_tables.sql`, reutilizado em 154 e outros |
| `get_user_organization_id()` existe para RLS | ✅ Confirmado — usado em migrations 138, 141, 154 e especificado como padrão do projeto |
| `agent_configs` existe como tabela | ✅ Criada em migration 106, estendida em 145 |
| `omni_contacts` tem colunas `display_name`, `phone`, `email` | ✅ Confirmado em migration 141 |
| Migrations 155, 156, 157 são os próximos números disponíveis | ✅ Último número existente é 154 — 155/156/157 são válidos |
| `schema_migrations` table existe com coluna `version` | ✅ Usada extensivamente em todas as migrations |
| RLS com `organization_id = get_user_organization_id()` é o padrão do projeto | ✅ Padrão confirmado em 154, 141, 138, etc. |
| `chatbot_flows` pode ter UNIQUE parcial para `status='active'` | ✅ Padrão válido em PostgreSQL — já usado em outras tabelas (ex: `omni_contacts` unique parcial) |

---

## Assumptions Não Verificadas / Incorretas ❌

| Assunção | Status |
|---|---|
| Router busca contato via `omni_contacts.external_id` | ❌ **Errado.** Não existe `external_id` em `omni_contacts`. O identificador externo está em `omni_contact_identities.external_user_id`. O lookup correto é via `upsert_omni_contact_identity()` |
| `contact_flow_state.channel` com 5 subtipos é consistente com o modelo de contatos | ❌ **Inconsistente.** Migration 149 consolidou `omni_contact_identities.channel_type` para 3 canais canônicos (`whatsapp`, `instagram`, `facebook`). O design mistura os dois modelos |
| `send_list` é um dos 8 tipos de nó do motor | ❌ **Errado.** Presente na response shape e no mapeamento n8n, mas ausente dos tipos de nó da Seção 1 e da lógica do motor (Seção 4) |
| `INSERT ... ON CONFLICT (id)` funciona quando `p_id IS NULL` | ❌ **Errado.** NULL não aciona ON CONFLICT em PostgreSQL |

---

## Contagem de findings por severidade

| Severidade | Quantidade |
|---|---|
| HIGH | 3 (Findings 1, 4, 5) |
| MEDIUM | 6 (Findings 2→Seção1, 6, 7, 8, 9 + Finding Seção3/MEDIUM recontado) |
| NIT | 4 (Findings 3, 10, 11, 12) |

**Veredicto: CHANGES_REQUESTED** — 3 HIGH + 5 MEDIUM bloqueiam implementação segura.
