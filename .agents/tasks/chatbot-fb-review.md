# Chatbot Flow Builder — Fase 1

Implementa o motor determinístico de fluxos conversacionais do C8 Control. O n8n faz uma única chamada POST ao `bot-router`, que decide entre delegar ao fluxo humanizado existente (`mode:'n8n'`) ou executar um fluxo visual configurado no frontend (`mode:'flow'`). O estado da conversa é persitido em `contact_flow_state` no Banco A. As três migrations criam as duas tabelas e os campos de toggle, mais quatro RPCs que o motor usa via `service_role`. A Edge Function é composta por seis arquivos TypeScript com responsabilidades bem separadas.

Watch for: (1) `expires_at` é **nullable** na migration 157 mas `NOT NULL` no design — isso permite inserir estados com `expires_at = null`, o que quebra o índice `idx_cfs_expires` e a semântica da coluna **(confirmed)**; (2) `resolve_bot_strategy` retorna `definition` completo no payload JSON, gerando um round-trip de dados potencialmente grande para cada mensagem **(confirmed)**; (3) o contador `hops++` ocorre **após** o `state.current_node_id = result.nextNodeId`, o que significa que o primeiro nó executado não conta — um fluxo pode executar 51 nós antes do guard disparar **(confirmed)**; (4) o `upsert_flow_state` em `engine.ts` passa `null` como `p_expires_at` para estados terminais, mas a coluna aceita null apenas porque a migration omitiu `NOT NULL` — se o design for corrigido para `NOT NULL`, isso quebraria o motor **(confirmed)**.

**Verdict**: NEEDS_CHANGES

---

## High-level view

Migration 157 tem uma divergência de nullabilidade em `expires_at` em relação ao design: o design declara `NOT NULL`, a migration omite essa constraint, e o motor intencionalmente grava `null` para estados terminais. A decisão é coerente internamente, mas não está documentada, criando risco se uma migration futura tentar corrigir para `NOT NULL`.

`resolve_bot_strategy` diverge do design ao incluir `definition` completo no payload de retorno, além do `flow_id`. O router usa isso no caminho 5b (novo gatilho), evitando um SELECT extra. No caminho de retomada (5a), o router busca a `definition` separadamente mesmo assim — o campo fica carregado sem uso nesse caminho.

O engine tem off-by-one no contador de hops: `hops++` ocorre após o avanço de nó, então o guard de `MAX_HOPS=50` permite até 51 execuções. O fallback `mode:'n8n'` cobre todos os caminhos de erro, incluindo o `catch` externo em `index.ts`.

<details>
<summary>Issues (4)</summary>

1. **expires_at nullable vs NOT NULL** — A coluna `expires_at` em `contact_flow_state` é declarada sem `NOT NULL` (migration 157, linha 31), diferindo do design. O engine passa `null` intencionalmente para estados terminais via `isTerminal ? null : state.expires_at`. Alinhar: ou documentar que null é o valor correto para terminais e aceitar a diferença do design, ou adicionar uma coluna separada `completed_at` e manter `expires_at NOT NULL` apenas para estados `waiting`.

2. **resolve_bot_strategy retorna definition completo** — A RPC retorna `definition` (todo o JSON do fluxo) junto com `flow_id`, mas o design especificava apenas `{mode, flow_id}`. Para fluxos grandes isso aumenta o payload de cada chamada. No caminho de retomada (5a), o router busca `definition` separadamente do banco mesmo assim — ou seja, o `definition` embutido no `strat` só é usado no caminho 5b (novo trigger), mas é sempre carregado mesmo quando o caminho é 5a ou `mode='n8n'`. Separar em dois campos ou documentar o desvio do design.

3. **Hops off-by-one** — Em `engine.ts`, `hops++` ocorre após `state.current_node_id = result.nextNodeId` (linha 113), fora do guard de nó `wait`/`done`. O primeiro nó do loop roda com `hops=0`; o guard dispara em `hops >= MAX_HOPS` depois que `MAX_HOPS` nós já avançaram. Na prática o motor pode executar 51 nós antes de parar. Mover o incremento para o início do loop (`hops++` antes de `findNode`) ou ajustar para `hops < MAX_HOPS - 1`.

4. **go_to_flow — upsert do estado corrente pode usar id=null** — Em `nodes.ts`, o `go_to_flow` chama `upsert_flow_state` com `p_id: state.id ?? null`. Se `state.id` for undefined (estado recém-criado não retornou id, ou o `newId` retornado pelo RPC foi ignorado no `go_to_flow` recursivo interno), a chamada vai inserir uma nova linha ao invés de atualizar a existente, violando o unique index `uq_cfs_active_state` se o estado original ainda estava `running`. Confirmar que `state.id` é sempre definido quando `go_to_flow` executa em profundidade > 0.

</details>

<details>
<summary>Details</summary>

### expires_at: nullable na tabela, null gravado pelo motor

O design (Seção 2c) declara `expires_at TIMESTAMPTZ NOT NULL DEFAULT (now() + INTERVAL '24 hours')`. A migration 157 omite o `NOT NULL`:

```sql
expires_at  TIMESTAMPTZ DEFAULT (now() + INTERVAL '24 hours'),
```

O `upsertState` em `engine.ts` grava null deliberadamente para estados terminais:

```typescript
const isTerminal = status === 'completed' || status === 'error';
p_expires_at: isTerminal ? null : state.expires_at,
```

Isso é comportamentalmente correto — estados `completed`/`error` não têm semântica de expiração. Mas cria dois problemas: (a) o índice `idx_cfs_expires WHERE (status = 'waiting')` não vai incluir linhas terminais de qualquer forma, então o null não quebra a indexação; (b) se o design for corrigido para `NOT NULL` numa migration futura, o motor quebra. O desvio precisa ser documentado ou resolvido com uma solução mais explícita.

### Hops off-by-one no engine loop

```typescript
while (hops < MAX_HOPS) {
  const node = find(state.current_node_id);   // executa nó N com hops=N-1
  // ... result
  state.current_node_id = result.nextNodeId;
  hops++;                                      // incrementa depois
}
```

O primeiro nó executa com `hops=0`. O último nó que ainda entra no loop tem `hops=49` (pré-incremento). Mas esse nó pode avançar `current_node_id` e retornar `nextNodeId` — o loop checa `hops < 50` de novo e executa o nó 51. O guard efetivo é 51 execuções, não 50.

### go_to_flow e state.id no nó recursivo

Quando `executeNode` é chamado recursivamente para um sub-fluxo (`go_to_flow`), o `newState` criado tem `id: newStateId as string`. Se `newStateId` for undefined (falha silenciosa no RPC sem lançar erro), `newState.id` fica como string `"undefined"`. A chamada subsequente de `upsert_flow_state` com `p_id = "undefined"` vai tentar fazer um UPDATE por id que não existe, retornar zero linhas e `v_id` será null — o `go_to_flow` não detecta esse caso.

### Cobertura de testes

Não há arquivos de teste para o motor (`engine.test.ts`, `nodes.test.ts`, `router.test.ts`). Os caminhos críticos sem cobertura incluem: retomada de nó `send_buttons` com handle inválido (reenvia botões), loop de `question` inválida (condição retorna ao nó de pergunta via aresta `no`), `go_to_flow` com `flow_id` inexistente, e o guard `MAX_HOPS`.

</details>

---

<details>
<summary>File map</summary>

- `migrations/155_bot_mode_toggle.sql` — Adiciona `bot_mode` e `bot_mode_per_channel` em `agent_configs`
- `migrations/156_chatbot_flows.sql` — Cria tabela `chatbot_flows` com RLS, trigger, unique partial indexes
- `migrations/157_contact_flow_state.sql` — Cria `contact_flow_state` e as 4 RPCs do motor (`resolve_bot_strategy`, `get_active_flow_state`, `upsert_flow_state`, `expire_flow_states`)
- `supabase/functions/bot-router/types.ts` — Tipos TypeScript de toda a camada (nós, arestas, actions, estado, request/response)
- `supabase/functions/bot-router/variables.ts` — Resolução de templates `{{contact.X}}` e `{{var.X}}`
- `supabase/functions/bot-router/nodes.ts` — Execução dos 8 tipos de nó + helper `evaluate` de operadores
- `supabase/functions/bot-router/engine.ts` — Loop principal com guard `MAX_HOPS=50`, helper `upsertState`
- `supabase/functions/bot-router/router.ts` — Orquestração: estratégia → contato → estado → motor → resposta
- `supabase/functions/bot-router/index.ts` — Entry point Deno: CORS, health check, parse, cliente Supabase

</details>
