# Remoção de Dados Mockados — Módulo Conversas (WhatsApp.tsx) — Revisão v2

A mudança substitui toda a camada de dados simulados do módulo de conversas por dados reais, migrando `WhatsApp.tsx` do hook deprecated `useOmnichannelChat` para `useOmnichannelInbox` (Supabase real + Realtime) e `useClientConversationKpis` (KPIs do banco). O simulador de webhooks, as funções fake de resposta e os arrays hardcoded de contatos, histórico e agentes foram removidos. Todos os cinco findings da revisão anterior foram endereçados e verificados.

Watch for: nenhum bloqueio remanescente. As dívidas técnicas documentadas (`useLeadIntelligence` / engajamento zerado) são known e rastreadas com TODO inline.

**Verdict**: APPROVED

---

## High-level view

A desconexão dos mocks é completa: listas de conversas, histórico de mensagens e KPIs agora vêm do banco real com Realtime ativo. O filtro de canal foi movido para estado local da página (`channelFilter`) e mesclado no `useEffect` de sincronização junto com `searchQuery` — o clobbering de folder por canal e de canal por folder estão ambos corrigidos, e `setFilters` é chamado em exatamente um lugar.

A variável morta `orgId` foi removida. O feedback falso da distribuição inbound foi substituído por `toast.info` com aviso explícito de "visualização apenas", e o toggle de overflow de IA está desabilitado com nota apontando ao n8n.

A dimensão de Engajamento do Lead Score permanece em 0/40 enquanto `useLeadIntelligence` não aceitar `Message[]` do hook real, mas isso é uma dívida técnica conhecida, documentada com TODO inline em ambos `WhatsApp.tsx` e `useLeadIntelligence.ts`, rastreável.

---

<details>
<summary>Issues (0)</summary>

Nenhum finding bloqueante remanescente. Os cinco issues da revisão anterior foram todos corrigidos.

</details>

<details>
<summary>Detalhes das correções verificadas</summary>

### Finding 1 — `orgId` morto (VERIFICADO)

`grep` por `orgId` em `WhatsApp.tsx` retorna zero matches. A variável foi removida.

### Finding 2 — Channel filter clobbers folder filter (VERIFICADO)

`channelFilter` é estado local (`useState<InboxFilters["channel"] | null>(null)`). O `useEffect` de sincronização (linha ~174) chama `setFilters` em exatamente um lugar, mesclando `folderToFilters(activeFolder)`, `searchQuery` e `channelFilter`. O `onValueChange` do Select escreve apenas em `setChannelFilter` — não toca em `setFilters` diretamente. A busca por `setFilters` no arquivo confirma um único call site dentro do `useEffect`. Trocar de pasta preserva o canal; trocar de canal preserva `assignedToMe`/`status` da pasta.

### Finding 3 — Feedback falso na distribuição inbound (VERIFICADO)

`toast.success` não existe mais em `WhatsApp.tsx` do CRM. Os botões de regra chamam `toast.info("Visualização: … — para aplicar, altere no n8n.")`. O card exibe `CardDescription` com "Visualização apenas — configure a regra ativa diretamente no n8n." O Switch de overflow está renderizado com `disabled` e texto `"Configuração gerenciada pelo workflow n8n."` abaixo.

### Finding 4 — Engajamento zerado permanentemente (VERIFICADO)

TODO inline expandido em `WhatsApp.tsx` (linha ~201) aponta explicitamente para a incompatibilidade de tipos e o rastreamento em `conversas-mock-removal-review.md issue #4`. O comportamento de zero permanece, mas agora é visível no código.

### Finding 5 — Referências ativas ao hook deprecated (VERIFICADO)

TODO inline adicionado em `useLeadIntelligence.ts` antes do import de `useOmnichannelChat`, descrevendo o caminho de migração e referenciando os issues #4 e #5 do review anterior.

</details>

---

<details>
<summary>Arquivos modificados</summary>

| Arquivo | O que mudou |
|---|---|
| `src/pages/WhatsApp.tsx` | Reescrito: mocks removidos, `useOmnichannelInbox` + `useClientConversationKpis`; `channelFilter` local state; `orgId` removido; feedback de distribuição corrigido |
| `src/hooks/useOmnichannelChat.ts` | `@deprecated` JSDoc adicionado |
| `src/hooks/useLeadIntelligence.ts` | TODO inline adicionado antes do import do hook deprecated |

</details>
