# Diagnóstico: NFS-e ficando presa em "processando" após emissão

**Data:** 2025-01
**Tipo:** Investigação somente-leitura (nenhum código alterado, nenhum servidor reiniciado)
**Workspace:** c:\automacoes\CRM

---

## Resposta resumida (TL;DR)

As notas não saem de `processando` por uma combinação de **três defeitos encadeados**:

1. **Vocabulário de status incompatível (causa primária).** O n8n e a Edge Function `notaas-webhook` gravam `status = 'autorizada'` no banco, mas o frontend inteiro só reconhece `'emitida'` como sucesso. Mesmo quando o n8n recupera a nota, ela cai num status que o frontend não conhece — nunca aparece na aba "Autorizadas", e o `InvoiceStatusBadge` quebra tentando ler `STATUS_CONFIG['autorizada']` (indefinido).

2. **O caminho do webhook de emissão (n8n) provavelmente não persiste o status.** Após chamar a Notaas (`POST /api/v1/emitir`), o workflow consulta `GET /api/v1/invoices/{{$json.invoiceId}}/status`, mas `$json.invoiceId` vem da resposta da Notaas — que, pelo cliente direto (`notaasClient.ts`), devolve o id no campo `id`, não `invoiceId`. O `$json.invoiceId` fica `undefined`, a URL vira `.../invoices/undefined/status`, a requisição falha, a execução do n8n aborta e os nós de UPDATE no Supabase nunca rodam → a nota permanece `processando`.

3. **Bug no workflow ativo: a rota "Processando" grava `rejeitada`.** No workflow **ativo** (`Maestr.IA — Fiscal NFS-e (Notaas).json`, `active: true`), o switch `Rotas` mapeia o status Notaas `processing` para o nó `Update Status Invoice Processando`, que escreve `status = 'rejeitada'` (erro de copiar/colar — deveria ser `processando`). Existe um refactor corrigido (`n8n_workflow_nfse.json`, `active: false`) com o `statusMap` correto, mas ele **não está implantado**.

4. **O frontend depende 100% do n8n, sem fallback nem timeout.** Em `src/hooks/useInvoices.ts`, a mutation `emit` cria a nota como `processando`, dispara o n8n em best-effort (erros engolidos via `console.warn`) e **não faz nenhum UPDATE local**. Não há fallback para a Notaas direta quando o n8n falha, não há timeout/recuperação automática, e a única "recuperação" (`syncStatus`) apenas re-dispara o mesmo webhook n8n. Se o n8n estiver fora/misconfigurado, a nota fica em `processando` indefinidamente; o único mecanismo de auto-recuperação é o agendador de 15 min — que mora na mesma instância n8n (sujeito às mesmas falhas) e grava `autorizada` (vide causa 1).

A consequência observada pelo usuário ("não está retornando como emitida as que estão sendo emitidas com sucesso") fecha com o cenário: a nota é emitida na Notaas, mas o CRM nunca a vê como `emitida`.

---

## Evidências do código

### 1. O frontend só conhece `emitida` (nunca `autorizada`)

`src/types/fiscal.ts` (linhas 5–6):
```ts
export type InvoiceStatus =
  'pendente' | 'processando' | 'aguardando' | 'emitida' | 'rejeitada'
  | 'cancelada' | 'cancelamento_pendente' | 'cancelamento_erro';
```
O tipo **não inclui `'autorizada'`**.

`src/components/fiscal/InvoiceStatusBadge.tsx` — `STATUS_CONFIG` é um `Record<InvoiceStatus, …>` sem `autorizada`. Se uma linha vier com `status === 'autorizada'`, `STATUS_CONFIG[status]` é `undefined` e `config.className`/`config.label` lançam `TypeError`, quebrando a renderização da lista.

`src/pages/FiscalPage.tsx`:
- `stats` (linhas ~259–269): `emitidas = filter(i => i.status === "emitida")` e `autorizadas: emitidas.length`.
- Aba "Autorizadas" (TabsContent): `<InvoiceList initialStatus="emitida" …>`.
- `noPdfInvoices` (linhas ~253): `i.status === "emitida" && !i.pdf_url`.

`src/components/clients/ContractDetailPage.tsx` (linha 534) e `src/components/c8control/C8TenantDetail.tsx` (linha 1006):
```ts
const isAutorizada = linkedInvoice?.status === "emitida";   // variável chama "autorizada", compara "emitida"
```

Ou seja, `autorizada` é um status órfão: não aparece em aba nenhuma, não entra em estatística nenhuma, e o badge quebra ao tentar desenhá-lo.

### 2. A Edge Function `notaas-webhook` grava `autorizada`

`supabase/functions/notaas-webhook/index.ts`:
- Evento `nfse.autorizada` → `update({ status: "autorizada", numero, pdf_url, xml_url, emitida_em })`.
- Idempotência: `if (invoice.status === "autorizada") return …`.
- Evento `nfse.rejeitada` → `update({ status: "rejeitada", … })`.

Esta é a função que a plataforma Notaas chama (server-to-server) quando uma nota é autorizada/rejeitada. Mesmo que ela funcione perfeitamente, grava um status que o frontend não reconhece (causa 1).

### 3. A mutation `emit` depende 100% do n8n, sem fallback quando o n8n está configurado

`src/hooks/useInvoices.ts` — mutation `emit`:
- Linhas 226–227: `const n8nUrl = notaasConfig.n8n_webhook_url?.trim();`
- Linhas 229–266 (caminho n8n): `if (n8nUrl) { try { await fetch(n8nUrl, …, signal: AbortSignal.timeout(30_000)) } catch (n8nErr) { console.warn("[useInvoices] Falha ao acionar n8n (best-effort):", n8nErr) } return invoice as Invoice; }` — **não há UPDATE local**, o erro é engolido e o retorno é a nota ainda em `processando`. O comentário na linha 264 diz "invoice fica em 'pendente'", mas o status real gravado é `processando`.
- Linhas 279–280+ (fallback direto): só executa quando `n8nUrl` é vazio. Aqui chama `emitirNFSe(notaasConfig, …)` e faz o UPDATE para `emitida` (ou `rejeitada` em erro). Esse caminho **funciona** — mas ele jamais roda quando `n8n_webhook_url` está configurada.

Polling (linhas 129–136): refaz a query a cada 15 s **enquanto** houver notas `processando`/`aguardando`. Isso só ajuda a *detectar* a mudança que o n8n gravou; não resolve nada se o n8n nunca gravar.

`syncStatus` (linhas 488–493): exige `n8nUrl` (`if (!n8nUrl) throw`), então a "verificação" também depende do n8n.

### 4. O n8n grava `autorizada`, e o caminho de emissão provavelmente aborta antes do UPDATE

Existem **duas** versões do workflow no repositório:

| Arquivo | `active` | Tamanho | statusMap `processing` | statusMap `issued` |
|---|---|---|---|---|
| `docs/n8n_workflows/Maestr.IA — Fiscal NFS-e (Notaas).json` | **true** | 59 KB | → `rejeitada` (bug) | → `emitida` |
| `docs/n8n_workflows/n8n_workflow_nfse.json` | **false** | 12 KB | → `processando` (correto) | → `emitida` |

A versão ativa tem um nó agendador `A cada 15 minutos` → `Verificar Notas em Processamento` (nó de código). Esse nó:
- Busca `invoices?status=eq.processando&updated_at=lt.{cutoff 10 min}` (até 50).
- Se tem `notaas_id`: consulta a Notaas e grava `status: 'autorizada'` (e `rejeitada` se 404).
- Se **não** tem `notaas_id`: **re-emite** na Notaas (`POST /api/v1/emitir` de novo) e grava `status: 'autorizada'`.

Problemas desse nó:
- Grava `autorizada`, não `emitida` (causa 1).
- Re-emite notas sem `notaas_id` → pode criar **duplicatas** na Notaas.
- Depende das variáveis `$env.SUPABASE_URL`/`$env.SUPABASE_SERVICE_KEY` estarem configuradas no n8n; se faltarem, o nó lança e nada é atualizado.

No caminho do webhook de emissão da versão ativa:
- `Chamar API Notaas` (POST `/api/v1/emitir`) → `Consultar Notas` (GET `/api/v1/invoices/{{$json.invoiceId}}/status`).
- A URL de `Consultar Notas` usa `$json.invoiceId`, vindo da resposta de `Chamar API Notaas`. O cliente direto (`src/lib/notaasClient.ts`, linha `id: String(res.id ?? "")`) mostra que a Notaas devolve o id em `id`, **não** em `invoiceId`. Logo `$json.invoiceId` tende a ser `undefined` → URL `…/invoices/undefined/status` → falha → execução aborta → os nós `Update Status Invoice *` (que fazem o PATCH no Supabase) nunca rodam → a nota fica em `processando`.
- Mesmo que `Consultar Notas` funcione, o switch `Rotas` manda `processing` → nó `Update Status Invoice Processando` que grava `status = 'rejeitada'` (bug confirmado no campo `fieldValue`).

### 5. O cliente direto prova que o caminho sem-n8n funciona e é síncrono

`src/lib/notaasClient.ts` → `emitirNFSe` chama a Edge Function `notaas-emit` (proxy server-side) que faz `POST /api/v1/emitir` e devolve `{ id, protocol, numero, pdf_url, xml_url, emitida_em }`. **Não há segunda chamada de status** — a emissão é tratada como síncrona. Isso reforça que o passo extra `Consultar Notas` do n8n é desnecessário e é o ponto provável de falha (causa 2).

`supabase/functions/notaas-emit/index.ts` confirma: `POST {baseUrl}/api/v1/emitir` e repassa a resposta; não existe endpoint `/invoices/{id}/status` envolvido.

---

## Conclusões

- **Causa primária (vocabulário):** `autorizada` (n8n + Edge Function) vs `emitida` (frontend). Qualquer nota recuperada automaticamente some ou quebra a UI.
- **Causa provável do "preso em processando":** o webhook de emissão do n8n aborta no passo `Consultar Notas` (campo `invoiceId` indefinido), então nunca grava o status; e/ou o n8n está com credenciais Supabase ausentes, então nem o agendador de 15 min consegue atualizar.
- **Causa agravante:** a mutation `emit` não tem fallback/timeout quando o n8n falha — a nota só sai de `processando` se o n8n conseguir gravar, e o n8n grava num status que o frontend não entende.
- **Defeito latente:** o workflow ativo marca `processing` como `rejeitada`; existe um refactor corrigido, mas inativo.

---

## Correções recomendadas (não implementadas — apenas recomendadas)

> Priorize pela ordem. A correção B (frontend resiliente) é a de menor risco e maior efeito imediato; a A alinha o vocabulário; a C remove a dependência frágil do n8n; a D/E são ajustes do workflow.

### A. Unificar o status de sucesso em `emitida`

1. **Edge Function `notaas-webhook`** (`supabase/functions/notaas-webhook/index.ts`):
   - Trocar `status: "autorizada"` por `status: "emitida"` (evento `nfse.autorizada`).
   - Ajustar a guarda de idempotência: `if (invoice.status === "emitida")`.
2. **n8n** — agendador `Verificar Notas em Processamento` e resposta "Já Autorizada": gravar `emitida` em vez de `autorizada`. (Ou, melhor, ativar o refactor `n8n_workflow_nfse.json`, que já usa `emitida`/`processando`/`rejeitada` corretamente — vide E.)
3. **Migration única** para normalizar o histórico:
   ```sql
   UPDATE invoices SET status = 'emitida' WHERE status = 'autorizada';
   ```
   Verificar antes com: `SELECT status, count(*) FROM invoices GROUP BY status ORDER BY status;`

### B. Tornar o frontend resiliente a `autorizada` (defensivo, imediato)

1. `src/types/fiscal.ts`: adicionar `'autorizada'` ao `InvoiceStatus`.
2. `src/components/fiscal/InvoiceStatusBadge.tsx`: adicionar entrada `autorizada` em `STATUS_CONFIG` (mesmo verde do `emitida`, label "Autorizada"). Isto evita o crash do badge.
3. `src/hooks/useInvoices.ts` e `src/pages/FiscalPage.tsx`: tratar `autorizada` como equivalente a `emitida` em `stats`, na aba "Autorizadas" (`initialStatus` aceitando ambos, ou filtro `["emitida","autorizada"]`), em `noPdfInvoices` e no polling. (Opcional: normalizar na leitura — mapear `autorizada`→`emitida` no `queryFn` para simplificar.)

### C. Adicionar fallback/timeout na mutation `emit` (remove a dependência 100% n8n)

Em `src/hooks/useInvoices.ts` (bloco `if (n8nUrl)`, linhas 229–266):
- Em vez de engolir o erro silenciosamente, capturar falha do `fetch` (ou resposta não-2xx) e **cair no caminho direto** já existente (linhas 279+, `emitirNFSe` + UPDATE para `emitida`). Hoje esse caminho só roda quando `n8nUrl` é vazio.
- Ampliar `syncStatus` (linhas 488–493) para, quando o n8n estiver configurado, consultar a Notaas **diretamente** (extender a Edge Function `notaas-emit` com `action: "consultar"`) em vez de depender do n8n. Assim a recuperação não depende da saúde do n8n.
- Opcional: timeout — se uma nota está em `processando` há mais de N minutos e sem `notaas_id`, o polling dispara uma re-emissão direta (best-effort).

### D. Corrigir o passo `Consultar Notas` do n8n (ou eliminá-lo)

- Usar o campo correto da resposta da Notaas (provável `id`, não `invoiceId`), ou
- Remover a segunda chamada de status e usar a resposta síncrona de `POST /api/v1/emitir` (como faz `notaasClient.ts`), gravando `notaas_id`/`numero`/`pdf_url`/`status` diretamente.

### E. Ativar o workflow refactorizado (opcional, resolve D + o bug `processing`)

`docs/n8n_workflows/n8n_workflow_nfse.json` (`active: false`) já tem o `statusMap` correto (`processing → processando`, `issued → emitida`) e um único PATCH que persiste `notaas_id` mesmo em estados não-terminais. Antes de ativar, ajustar: (i) gravar `emitida` (não `autorizada`); (ii) incluir `id` como fallback em `Preparar PATCH` além de `invoiceId`; (iii) confirmar variáveis de ambiente `SUPABASE_URL`/`SUPABASE_SERVICE_KEY` no n8n; (iv) reanexar o agendador de 15 min (e o webhook de PDF) — eles não existem nesse arquivo.

---

## Arquivos e linhas exatas

| Arquivo | Linha(s) | Relevância |
|---|---|---|
| `src/hooks/useInvoices.ts` | 129–136 | Polling 15s só enquanto `processando`/`aguardando` |
| `src/hooks/useInvoices.ts` | 226–266 | `emit`: caminho n8n, best-effort, sem UPDATE local, sem fallback |
| `src/hooks/useInvoices.ts` | 279–280+ | `emit`: fallback direto `emitirNFSe` (só roda sem `n8nUrl`) |
| `src/hooks/useInvoices.ts` | 488–493 | `syncStatus`: depende do n8n (`if (!n8nUrl) throw`) |
| `src/types/fiscal.ts` | 5–6 | `InvoiceStatus` sem `autorizada` |
| `src/components/fiscal/InvoiceStatusBadge.tsx` | STATUS_CONFIG | sem `autorizada` → crash em runtime |
| `src/pages/FiscalPage.tsx` | 259–269 | `stats` contam só `emitida` |
| `src/pages/FiscalPage.tsx` | aba "autorizadas" | `initialStatus="emitida"` |
| `src/lib/notaasClient.ts` | `emitirNFSe` | prova que a Notaas devolve `id` (não `invoiceId`) e é síncrona |
| `supabase/functions/notaas-emit/index.ts` | — | proxy `POST /api/v1/emitir`; sem endpoint de status |
| `supabase/functions/notaas-webhook/index.ts` | `nfse.autorizada` | grava `status: "autorizada"` (não `emitida`) |
| `docs/n8n_workflows/Maestr.IA — Fiscal NFS-e (Notaas).json` | `active: true` | workflow ativo: `Consultar Notas` com `$json.invoiceId`; rota `processing`→`rejeitada`; agendador grava `autorizada` |
| `docs/n8n_workflows/n8n_workflow_nfse.json` | `active: false` | refactor corrigido, não implantado |

---

## Verificação sugerida (somente leitura)

1. **Confirmar o status real no banco** (Supabase SQL Editor):
   ```sql
   SELECT status, count(*) FROM invoices GROUP BY status ORDER BY status;
   SELECT id, status, notaas_id, numero, created_at, updated_at
   FROM invoices WHERE status = 'processando'
   ORDER BY updated_at DESC LIMIT 20;
   ```
   - Se houver linhas com `status = 'autorizada'`, confirma a causa 1 (vocabulário).
   - Notas `processando` com `notaas_id` nulo e `updated_at` antigo indicam que o webhook de emissão do n8n não persistiu (causa 2).

2. **Verificar credenciais do n8n**: confirmar que `SUPABASE_URL` e `SUPABASE_SERVICE_KEY` estão definidas nas variáveis de ambiente do n8n (usadas pelo agendador e pelo workflow de emissão). Sem elas, nada grava.

3. **Inspecionar execuções do n8n**: procurar execuções falhando no nó `Consultar Notas` (erro 404/undefined na URL). Isso confirmaria a causa 2.

4. **Comparar workflow implantado**: checar no n8n se o workflow ativo corresponde ao `Maestr.IA — Fiscal NFS-e (Notaas).json` (com os bugs) ou ao refactor inativo.

---

## Notas

- Não foi possível acessar o banco nem a instância n8n em produção; as conclusões sobre `autorizada` no banco e a falha do `Consultar Notas` são inferências fortes a partir do código, confirmáveis pelos passos de verificação acima.
- O campo `status` da tabela `invoices` é `VARCHAR(30)` (migration `015_create_invoices_table.sql`), não um enum Postgres — qualquer string é aceita, o que permitiu `autorizada` e `emitida` coexistirem sem erro de banco.
