# Implementation Plan — Tabs FAQ / Políticas / Serviços no Conhecimento do Chatbot

## Contexto (descoberto na exploração do código)

- **Tabelas** (definidas em `migrations/106_agent_configs_knowledge_base.sql`, Banco A — Supabase da agência):
  - `public.client_knowledge_faqs`: `id UUID`, `client_id UUID`, `organization_id UUID`, `question TEXT NOT NULL`, `answer TEXT NOT NULL`, `keywords TEXT[] DEFAULT '{}'`, `category TEXT` (nullable), `priority INTEGER NOT NULL DEFAULT 0`, `active BOOLEAN NOT NULL DEFAULT true`, `created_at TIMESTAMPTZ`, `updated_at TIMESTAMPTZ`.
  - `public.client_knowledge_policies`: `id UUID`, `client_id UUID`, `organization_id UUID`, `title TEXT NOT NULL`, `content TEXT NOT NULL`, `policy_type TEXT NOT NULL DEFAULT 'geral'` com `CHECK (policy_type IN ('devolucao','entrega','pagamento','privacidade','cancelamento','geral'))`, `active BOOLEAN NOT NULL DEFAULT true`, `created_at`, `updated_at`.
  - `public.client_knowledge_services`: `id UUID`, `client_id UUID`, `organization_id UUID`, `name TEXT NOT NULL`, `description TEXT NOT NULL`, `price_info TEXT` (nullable), `duration_info TEXT` (nullable), `availability TEXT` (nullable — **não entra no form**), `category TEXT` (nullable), `keywords TEXT[] DEFAULT '{}'`, `active BOOLEAN NOT NULL DEFAULT true`, `created_at`, `updated_at`.
  - Todas têm RLS habilitada com política `USING (organization_id = get_user_organization_id())`. O JWT do cliente C8 Control não carrega `organization_id`, então queries diretas são bloqueadas → exige RPCs `SECURITY DEFINER`.
  - Já existe em 106 a RPC `get_client_knowledge_context(p_client_id)` (JSONB agregado, leitura pelo n8n). As novas RPCs de leitura abaixo usam `RETURNS SETOF <tabela>` para consumo tipado pelo frontend.

- **Padrão de RPC a espelhar** (`migrations/126_oauth_tokens_client_rpc.sql`): `SECURITY DEFINER`, `SET search_path = public`, `LANGUAGE plpgsql`, `GRANT EXECUTE ON FUNCTION ... TO authenticated, anon, service_role;` e ao final `INSERT INTO public.schema_migrations (version) VALUES ('...') ON CONFLICT (version) DO NOTHING;`.

- **Padrão de UI a seguir** (`src/pages/public-dashboard/AvisosPage.tsx`): `PageHeader` (título + descrição + botão de ação), lista de cards em `card-surface divide-y`, `StatusBadge` (props `status: string` → "active"/"inactive"), `Switch` para toggle de ativo, `Dialog` com form (criar/editar), `DeleteConfirmDialog` (props `open/onOpenChange/onConfirm/itemName/isLoading`). Hooks: `useQuery`/`useMutation`/`useQueryClient` de `@tanstack/react-query`, `toast` de `sonner`, ícones `Plus/Pencil/Trash2/Loader2` de `lucide-react`. As mutations invalidam a queryKey e não dependem do valor de retorno.

- **Hooks de cliente** (`ChatbotConhecimentoPage.tsx` atual): `useDynamicClient()` retorna `SupabaseClient | null` (já com a sessão JWT do cliente injetada via `setSession`). As tabs Contato/Horários usam `dc.from("ai_settings")...` diretamente. As novas tabs devem usar `dc.rpc("<nome>", { ... })` porque a RLS bloqueia acesso direto às tabelas `client_knowledge_*`.
  - `useClientAuth()` (em `src/hooks/useClientAuth.ts`) expõe `auth` com `auth.id` (= client_id) e `auth.organization_id`. Esses dois valores alimentam os parâmetros `p_client_id` e `p_organization_id` das RPCs de escrita.

- **Componentes UI disponíveis** (confirmados): `@/components/ui/switch`, `@/components/ui/select` (`Select/SelectContent/SelectItem/SelectTrigger/SelectValue`), `@/components/ui/dialog` (`Dialog/DialogContent/DialogHeader/DialogTitle/DialogFooter/DialogDescription`), `@/components/ui/input`, `@/components/ui/label`, `@/components/ui/button`, `@/components/ui/card`. Compartilhados em `./components/`: `PageHeader`, `StatusBadge`, `DeleteConfirmDialog`, `CredentialsErrorState`.

- **Build/type-check**: `package.json` → `"build": "vite build"`. `tsconfig.app.json` já tem `"noEmit": true`, `"skipLibCheck": true`, `"include": ["src"]`. Comando de verificação de tipos: `npx tsc -p tsconfig.app.json --noEmit`.

- **Regra bank-b-schema-sync NÃO se aplica**: a migration 129 é no Banco A. Não alterar `migrations/bank_b_full_schema.sql` nem o schema inline em `supabase/functions/provision-client-db/index.ts`.

- **Próxima migration**: a maior numerada no projeto é `126_oauth_tokens_client_rpc.sql`. A task pede `129_knowledge_base_client_rpcs.sql` (há salto 127/128, presumivelmente reservados/planejados). Seguir o número 129 conforme o brief.

---

## Itens

- [ ] 1. Criar a migration `migrations/129_knowledge_base_client_rpcs.sql` com todas as RPCs `SECURITY DEFINER` de leitura e escrita para FAQ, Políticas e Serviços.
      Criar 3 RPCs de leitura (`RETURNS SETOF <tabela>`, `ORDER BY` conforme especificado) + 9 RPCs de escrita (insert/update/delete por id, `RETURNS VOID`), todas `SECURITY DEFINER`, `SET search_path = public`, `LANGUAGE plpgsql`, `GRANT EXECUTE TO authenticated, anon, service_role`, usando `CREATE OR REPLACE FUNCTION` (idempotente). Encerrar com `INSERT INTO public.schema_migrations (version) VALUES ('129_knowledge_base_client_rpcs') ON CONFLICT (version) DO NOTHING;`.
      Assinaturas exatas:
      - Leitura:
        - `get_knowledge_faqs_for_client(p_client_id UUID) RETURNS SETOF client_knowledge_faqs` — `RETURN QUERY SELECT * FROM public.client_knowledge_faqs WHERE client_id = p_client_id ORDER BY priority DESC, created_at DESC;`
        - `get_knowledge_policies_for_client(p_client_id UUID) RETURNS SETOF client_knowledge_policies` — `ORDER BY created_at DESC`
        - `get_knowledge_services_for_client(p_client_id UUID) RETURNS SETOF client_knowledge_services` — `ORDER BY category, name`
      - Escrita (todas `RETURNS VOID`):
        - `insert_knowledge_faq(p_client_id UUID, p_organization_id UUID, p_question TEXT, p_answer TEXT, p_keywords TEXT[], p_category TEXT, p_priority INTEGER, p_active BOOLEAN)` — `INSERT INTO public.client_knowledge_faqs (client_id, organization_id, question, answer, keywords, category, priority, active) VALUES (p_client_id, p_organization_id, p_question, p_answer, p_keywords, p_category, p_priority, p_active);`
        - `update_knowledge_faq(p_id UUID, p_question TEXT, p_answer TEXT, p_keywords TEXT[], p_category TEXT, p_priority INTEGER, p_active BOOLEAN)` — `UPDATE ... SET question=p_question, answer=p_answer, keywords=p_keywords, category=p_category, priority=p_priority, active=p_active, updated_at=now() WHERE id=p_id;`
        - `delete_knowledge_faq(p_id UUID)` — `DELETE FROM public.client_knowledge_faqs WHERE id=p_id;`
        - `insert_knowledge_policy(p_client_id UUID, p_organization_id UUID, p_title TEXT, p_content TEXT, p_policy_type TEXT, p_active BOOLEAN)`
        - `update_knowledge_policy(p_id UUID, p_title TEXT, p_content TEXT, p_policy_type TEXT, p_active BOOLEAN)`
        - `delete_knowledge_policy(p_id UUID)`
        - `insert_knowledge_service(p_client_id UUID, p_organization_id UUID, p_name TEXT, p_description TEXT, p_price_info TEXT, p_duration_info TEXT, p_category TEXT, p_keywords TEXT[], p_active BOOLEAN)` (sem `availability` — coluna fica NULL)
        - `update_knowledge_service(p_id UUID, p_name TEXT, p_description TEXT, p_price_info TEXT, p_duration_info TEXT, p_category TEXT, p_keywords TEXT[], p_active BOOLEAN)`
        - `delete_knowledge_service(p_id UUID)`
      Notas: as RPCs de escrita recebem `p_client_id`/`p_organization_id` do frontend (vindos do `ClientAuthContext`, populado no login) — mesmo modelo de confiança do `get_oauth_tokens_for_client` (126) que o brief manda espelhar. Os `UPDATE`/`DELETE` filtram por `id`; não há filtro extra por client_id nessas duas (o `id` é PK e vem do card listado, já filtrado por `p_client_id` na leitura).
      Files: `c:\automacoes\C8 Control\migrations\129_knowledge_base_client_rpcs.sql` (novo)
      Verify: `npx tsc -p tsconfig.app.json --noEmit` (a migration não afeta o TS, mas confirma que o repositório segue compilando); e validar sintaxe SQL abrindo o arquivo — deve conter exatamente 12 `CREATE OR REPLACE FUNCTION` e o `INSERT INTO public.schema_migrations ... '129_knowledge_base_client_rpcs'`.

- [ ] 2. Implementar os três componentes funcionais (FaqTab, PoliticasTab, ServicosTab) em `ChatbotConhecimentoPage.tsx` e conectá-los ao `TABS` array e ao `TabContent`, removendo os placeholders.
      Estrutura comum (igual ao AvisosPage): `const { auth } = useClientAuth(); const clientId = auth?.id; const organizationId = auth?.organization_id; const dc = useDynamicClient();` + `useQueryClient`. Se `!dc` ou `!clientId`, retornar `<CredentialsErrorState />`. `useQuery` lê via `dc.rpc("<rpc_leitura>", { p_client_id: clientId })` com `enabled: !!dc && !!clientId`, `staleTime: 60_000`, e cast `(data ?? []) as <Tipo>[]`. Mutations via `dc.rpc("<rpc_escrita>", { ... })` lançando em `error`; `onSuccess` invalida a queryKey da lista; `onError` mostra `toast.error(e.message)`. Estado local: `dialogOpen`, `editingItem`, `form`, `deleteTarget`. Funções `openCreate`/`openEdit`/`handleSubmit`/`handleToggleStatus` espelhando AvisosPage. Card list com `PageHeader` (título + botão "Novo"), estado vazio, `StatusBadge`, `Switch` de toggle, botões editar/deletar, `Dialog` de form e `DeleteConfirmDialog`.

      Tipos a adicionar (interfaces `KnowledgeFaq`, `KnowledgePolicy`, `KnowledgeService` com as colunas listadas no contexto + interfaces de `FormState` de cada um).

      Imports a adicionar ao arquivo: `useClientAuth` de `@/hooks/useClientAuth`; `Pencil` de `lucide-react` (`Plus`, `Trash2`, `Loader2` já importados); `Switch` de `@/components/ui/switch`; `Select, SelectContent, SelectItem, SelectTrigger, SelectValue` de `@/components/ui/select`; `Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter, DialogDescription` de `@/components/ui/dialog`; `PageHeader`, `StatusBadge`, `DeleteConfirmDialog` de `./components/...`.

      FaqTab — campos do form: `question` (textarea, obrigatório), `answer` (textarea, obrigatório), `category` (Input texto livre), `priority` (Input number min=0 max=10), `keywords` (Input texto, vírgulas → `string[]` na submissão), `active` (Switch). Card: pergunta em destaque, resposta em texto menor, badge de categoria, badge ativo/inativo (`StatusBadge`). Mutations: `insert_knowledge_faq`/`update_knowledge_faq`/`delete_knowledge_faq` (toggle reutiliza o update com `active` invertido). QueryKey: `["knowledge_faqs", clientId]`.

      PoliticasTab — campos: `title` (Input, obrigatório), `content` (textarea, obrigatório), `policy_type` (Select com valores `devolucao|entrega|pagamento|privacidade|cancelamento|geral`), `active` (Switch). Card: título + tipo (badge) + prévia do conteúdo (truncado). Mutations: `insert_knowledge_policy`/`update_knowledge_policy`/`delete_knowledge_policy`. QueryKey: `["knowledge_policies", clientId]`.

      ServicosTab — campos: `name` (Input, obrigatório), `description` (textarea, obrigatório), `price_info` (Input texto livre), `duration_info` (Input texto livre), `category` (Input texto), `keywords` (Input texto, vírgulas → `string[]`), `active` (Switch). Card: nome + preço + duração + categoria (badge). Mutations: `insert_knowledge_service`/`update_knowledge_service`/`delete_knowledge_service`. QueryKey: `["knowledge_services", clientId]`.

      Keywords: no `form`, manter como `string` separado por vírgulas; na submissão converter `kw.split(",").map(s=>s.trim()).filter(Boolean)` para `p_keywords`; ao editar, converter `(item.keywords ?? []).join(", ")` de volta para string.

      Alteração do array `TABS`: remover `phase4: true` das entradas `faq`, `politicas` e `servicos` (manter `phase4: true` apenas em `docs`).

      Alteração do `switch` em `TabContent`: `case "faq"` → `<FaqTab />`; `case "politicas"` → `<PoliticasTab />`; `case "servicos"` → `<ServicosTab />`; `case "docs"` mantém o `<Phase4Placeholder .../>` (sem mudança).
      Files: `c:\automacoes\C8 Control\src\pages\public-dashboard\ChatbotConhecimentoPage.tsx`
      Verify: `npx tsc -p tsconfig.app.json --noEmit` — nenhum erro de TypeScript. Confirmar que apenas `docs` permanece com `phase4: true` (o badge "F4" some das tabs FAQ/Políticas/Serviços em tempo de build).

- [ ] 3. Verificar e commitar (sem push).
      Rodar a verificação de tipos; se houver erros, corrigir antes de commitar. Fazer stage apenas dos dois arquivos (`migrations/129_knowledge_base_client_rpcs.sql` e `src/pages/public-dashboard/ChatbotConhecimentoPage.tsx`) e commitar com a mensagem exata. Não empurrar agora.
      Comando: `git -C "c:\automacoes\C8 Control" add migrations/129_knowledge_base_client_rpcs.sql src/pages/public-dashboard/ChatbotConhecimentoPage.tsx` && `git -C "c:\automacoes\C8 Control" commit -m "feat: tabs FAQ/Politicas/Servicos funcionais no Conhecimento do Chatbot"`.
      Files: nenhum (operação git)
      Verify: `git -C "c:\automacoes\C8 Control" log -1 --pretty=format:"%s"` imprime `feat: tabs FAQ/Politicas/Servicos funcionais no Conhecimento do Chatbot`; e `git -C "c:\automacoes\C8 Control" status --short` mostra a working tree limpa desses dois arquivos (não devem aparecer como unstaged). Push é etapa posterior — não executar `git push`.

---

## Notas para o implementador

- **Escopo restrito**: mexer somente nos dois arquivos listados. O erro de build do `AgendaPage.tsx` (histórico da conversa) é outro projeto/outro problema — não tocar.
- **Não mexer no Banco B**: não alterar `migrations/bank_b_full_schema.sql` nem `supabase/functions/provision-client-db/index.ts`.
- **Idempotência da migration**: todas as funções usam `CREATE OR REPLACE FUNCTION`; o `INSERT INTO schema_migrations` usa `ON CONFLICT (version) DO NOTHING`. Pode ser re-executada sem erro.
- **Retorno das RPCs de escrita**: `RETURNS VOID` é suficiente — o frontend invalida a queryKey para refazer a leitura (mesma estratégia do AvisosPage, que não usa o valor de retorno das mutations).
- **RLS**: as RPCs rodam como owner (bypass de RLS); o `p_client_id`/`p_organization_id` vêm do `ClientAuthContext` autenticado, no mesmo modelo de confiança já adotado em `126_oauth_tokens_client_rpc.sql`.
