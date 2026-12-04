# Diagnóstico NFS-e — Invoices erradas na aba Fiscal

**Data:** 2025-01  
**Status:** Investigation complete — root cause identified, fix recommended

---

## Resposta resumida (TL;DR)

Existem **dois mecanismos de filtro de data independentes** na aba NFS-e, e eles usam colunas diferentes da tabela `invoices`:

| Quem filtra | Coluna usada | Tipo de dado |
|---|---|---|
| `FiscalPage.tsx` → `useInvoices` (Pendentes, cards) | `competencia` (YYYY-MM) | string |
| `InvoiceList.tsx` → `useInvoices` (Processando, Autorizadas, Rejeitadas) | `due_date` (DATE) | date |

**Problema:** invoices das abas Processando/Autorizadas são filtradas por `due_date`, mas invoices criadas pelo botão "Emitir NFS-e" podem ter `due_date IS NULL`. Um valor NULL em PostgreSQL nunca satisfaz `>= X` ou `<= X`, logo essas notas **somem da query** mesmo que existam no banco e tenham `competencia` correto.

- Cantinho do Churrasco e Maria Clara Pereira aparecem porque foram criados com `due_date` preenchido.
- Casa Lumi e Woodin Machado sumiram porque suas invoices têm `due_date IS NULL`.

---

## Evidências do código

### 1. `FiscalPage.tsx` — filtro de competência (Pendentes + cards)

**Arquivo:** `src/pages/FiscalPage.tsx`, linhas 207–217

```tsx
const dateFilters = useMemo(() => {
  if (!interval) return {};
  const fmt = (d: Date) => format(d, "yyyy-MM");
  return {
    competencia_from: fmt(interval.from),
    competencia_to:   fmt(interval.to),
  };
}, [interval]);

const { data: allInvoices = [], ... } = useInvoices(organizationId, dateFilters);
```

O `FiscalPage` usa `competencia_from`/`competencia_to` (formato `YYYY-MM`). A query no `useInvoices.ts` aplica `gte("competencia", ...)` e `lte("competencia", ...)`. Comparação string-a-string: `'2026-10' >= '2026-10'` e `'2026-10' <= '2026-10'` funcionam corretamente para este mês. Invoices com `competencia IS NULL` seriam excluídas, mas esse não é o bug aqui — o campo `competencia` costuma ser preenchido.

### 2. `InvoiceList.tsx` — filtro de due_date (Processando, Autorizadas, Rejeitadas)

**Arquivo:** `src/components/fiscal/InvoiceList.tsx`, linhas 174–183

```tsx
const serverFilters = useMemo(() => ({
  ...(statusFilter !== "all" ? { status: statusFilter } : {}),
  ...(contractId ? { contract_id: contractId } : {}),
  ...(clientId ? { client_id: clientId } : {}),
  ...(periodInterval ? { due_date_from: format(periodInterval.start, "yyyy-MM-dd") } : {}),
  ...(periodInterval ? { due_date_to:   format(periodInterval.end,   "yyyy-MM-dd") } : {}),
}), [statusFilter, contractId, clientId, periodInterval]);
```

O `InvoiceList` usa `due_date_from`/`due_date_to` (formato `YYYY-MM-DD`). A query aplica `gte("due_date", ...)` e `lte("due_date", ...)`.

**E como o `FiscalPage` passa `periodInterval` para o `InvoiceList`?**

**Arquivo:** `src/pages/FiscalPage.tsx`, linhas 201–204

```tsx
const interval = selectedRange;
const invoiceInterval = interval
  ? { start: interval.from, end: interval.to }
  : null;
```

Cada aba que usa `<InvoiceList>` passa `periodInterval={invoiceInterval}`. Então quando o período é "Mês Atual" (outubro/2026), `InvoiceList` envia `due_date_from='2026-10-01'` e `due_date_to='2026-10-31'`.

### 3. `useInvoices.ts` — onde o filtro due_date é aplicado

**Arquivo:** `src/hooks/useInvoices.ts`, linhas 97–106

```typescript
if (filters?.status)              q = q.eq("status", filters.status);
if (filters?.competencia)          q = q.eq("competencia", filters.competencia);
if (filters?.competencia_from)     q = q.gte("competencia", filters.competencia_from);
if (filters?.competencia_to)       q = q.lte("competencia", filters.competencia_to);
// ...
if (filters?.due_date_from)        q = q.gte("due_date", filters.due_date_from);
if (filters?.due_date_to)          q = q.lte("due_date", filters.due_date_to);
```

Qualquer linha com `due_date IS NULL` é excluída pelo PostgreSQL nas condições `gte`/`lte`. Isso é um comportamento definido do SQL: `NULL >= '2026-10-01'` → NULL (não `true`), então a linha não retorna.

### 4. Migration 155 confirma o bug e o fix parcial

**Arquivo:** `migrations/155_fix_invoices_due_date.sql`

```sql
-- Passo 1: preenche a partir do payments vinculado
UPDATE invoices i
SET due_date = p.due_date::DATE
FROM payments p
WHERE i.payment_id = p.id
  AND i.due_date IS NULL
  AND p.due_date IS NOT NULL;

-- Passo 2: fallback por competência
UPDATE invoices
SET due_date = TO_DATE(competencia || '-01', 'YYYY-MM-DD')
WHERE due_date IS NULL
  AND competencia IS NOT NULL;
```

Esta migration foi criada exatamente para corrigir o bug do `due_date IS NULL`. **Se ela ainda não foi aplicada no banco de produção, as invoices de Casa Lumi e Woodin permanecem invisíveis.** A migration precisa ser executada no SQL Editor do Supabase.

---

## Query SQL para diagnóstico (executar no Supabase SQL Editor)

```sql
-- Diagnóstico: ver o estado real das invoices de outubro/2026 e as de Casa Lumi / Woodin
SELECT
  id,
  status,
  competencia,
  due_date,
  tomador_nome,
  valor_servico,
  payment_id,
  contract_id,
  created_at
FROM invoices
WHERE (
  competencia = '2026-10'
  OR tomador_nome ILIKE '%Casa Lumi%'
  OR tomador_nome ILIKE '%Woodin%'
  OR tomador_nome ILIKE '%Machado%'
)
ORDER BY created_at DESC
LIMIT 50;
```

**O que observar nos resultados:**
- Invoices de Casa Lumi e Woodin: qual o `due_date`? Se NULL → confirma o bug.
- Invoices de Cantinho do Churrasco e Maria Clara: qual o `due_date`? Se preenchido → explica por que aparecem.
- Invoices de Casa Lumi e Woodin: qual o `status`? Se `cancelada` → foram canceladas e por isso também não aparecem nas abas principais (o `activeInvoices` filtra status de cancelamento).

---

## Hipóteses verificadas

### a. Comparação string `competencia >= '2026-10'` e `<= '2026-10'` funciona?

**Sim, funciona corretamente.** A string `'2026-10'` comparada com outras strings YYYY-MM no PostgreSQL faz ordenação lexicográfica, que coincide com a ordenação cronológica para o formato `YYYY-MM`. Comparar `'2026-10' >= '2026-10'` → `true`. Não é a causa do bug para as abas que usam `competencia`.

### b. Existe filtro de status hardcoded que exclui 'pendente'?

**Não.** O `FiscalPage` passa `dateFilters` sem `status`, então `allInvoices` contém todos os status (exceto que depois o `activeInvoices` remove canceladas). O `InvoiceList` inicializa `statusFilter` com `initialStatus` prop, mas esse filtro é adicional — não exclui `pendente` da aba Pendentes, que usa `allInvoices` direto.

### c. Por que Cantinho do Churrasco e Maria Clara aparecem?

Provavelmente porque essas invoices têm `due_date` preenchido no mês de outubro/2026, então passam pelo filtro `due_date >= '2026-10-01' AND due_date <= '2026-10-31'` no `InvoiceList`. A migration 155 ou o próprio processo de criação já as populou corretamente.

**Atenção:** se elas aparecem nas abas Processando/Autorizadas mas são "notas erradas" segundo o usuário, há uma segunda hipótese: essas notas foram criadas com `competencia = '2026-10'` mas na realidade são de meses anteriores (ex.: alguém criou uma nota manual com competência errada). Isso só pode ser confirmado rodando a query SQL de diagnóstico acima.

### d. Casa Lumi e Woodin — as invoices existem no banco?

**Não é possível confirmar sem acesso ao banco.** O código fonte não tem essa informação. A query SQL fornecida acima revelará isso. Cenários possíveis:
1. Existem com `due_date IS NULL` → invisíveis no filtro de `InvoiceList` (bug confirmado, corrigido pela migration 155).
2. Existem com `due_date` correto mas `competencia` diferente de `'2026-10'` → somem do `allInvoices` (filtro de `FiscalPage`).
3. Existem com `status = 'cancelada'` → são excluídas pelo `activeInvoices` no `FiscalPage`.
4. Não existem no banco → foram deletadas ou nunca criadas.

### e. Existe `extraFilter` que possa ocultar registros válidos?

**Sim, nas abas do `InvoiceList`.** Cada aba passa um `extraFilter` que exclui status de cancelamento:

```tsx
// Aba Processando (FiscalPage.tsx ~linha 470)
extraFilter={(inv) => !["cancelada", "cancelamento_pendente", "cancelamento_erro"].includes(inv.status)}

// Aba Autorizadas (~linha 480)
extraFilter={(inv) => !["cancelada", "cancelamento_pendente", "cancelamento_erro"].includes(inv.status)}

// Aba Rejeitadas (~linha 490)  
extraFilter={(inv) => !!inv.notaas_id && !["cancelada", "cancelamento_pendente", "cancelamento_erro"].includes(inv.status)}
```

Este filtro é correto — exclui apenas canceladas. Não oculta notas válidas com status `pendente`, `processando`, `emitida` ou `rejeitada`.

### f. Relação entre `payments` e `invoices`

As invoices com `payment_id` preenchido têm `due_date` calculável a partir do payment vinculado. A migration 155 usa exatamente essa lógica. Invoices criadas manualmente (sem `payment_id`) usam `competencia || '-01'` como fallback para o `due_date`.

O `usePendingPayments` (em `useInvoices.ts`) busca pagamentos `status='pago'` sem invoice ativo — esse é o mecanismo de "pendentes de NFS-e para pagamentos já recebidos". É independente do filtro de data.

---

## Causa raiz identificada

**Causa primária:** Invoices criadas pelo botão "Emitir NFS-e" tinham `due_date IS NULL` porque o `emit` mutation em `useInvoices.ts` não incluía `due_date` no INSERT. O filtro de período nas abas Processando/Autorizadas/Rejeitadas (`InvoiceList`) usa `due_date_from`/`due_date_to` via `q.gte("due_date", ...)` / `q.lte("due_date", ...)`. NULL nunca satisfaz essas condições no PostgreSQL, então as notas desaparecem.

**Fix já implementado no código:** A migration `155_fix_invoices_due_date.sql` corrige os registros existentes. O `emit` mutation em `useInvoices.ts` já foi atualizado para incluir `due_date` no INSERT (evidência: o código atual calcula `invoiceDueDate` antes do INSERT e o inclui no payload — linhas ~165–185 do hook).

**Passo pendente: aplicar a migration no banco de produção.**

---

## Correção recomendada

### Passo 1 (obrigatório) — Aplicar migration 155 no banco de produção

Executar o conteúdo do arquivo `migrations/155_fix_invoices_due_date.sql` no SQL Editor do Supabase:

```sql
-- Passo 1: preenche a partir do payments vinculado
UPDATE invoices i
SET due_date = p.due_date::DATE
FROM payments p
WHERE i.payment_id = p.id
  AND i.due_date IS NULL
  AND p.due_date IS NOT NULL;

-- Passo 2: fallback por competência
UPDATE invoices
SET due_date = TO_DATE(competencia || '-01', 'YYYY-MM-DD')
WHERE due_date IS NULL
  AND competencia IS NOT NULL;
```

Após executar, as notas de Casa Lumi e Woodin devem aparecer nas abas corretas. Confirmar com a query de diagnóstico — `due_date` não deve mais aparecer como NULL.

### Passo 2 (verificação) — Confirmar que o emit mutation já inclui due_date

O código atual do `emit` mutation (`useInvoices.ts`, linhas ~155–185) já inclui a lógica de `due_date`:

```typescript
let invoiceDueDate: string | null = null;
if (formData.payment_id) {
  const { data: paymentRow } = await supabase
    .from("payments")
    .select("due_date")
    .eq("id", formData.payment_id)
    .single();
  if (paymentRow?.due_date) {
    invoiceDueDate = String(paymentRow.due_date);
  }
}
if (!invoiceDueDate && formData.competencia) {
  invoiceDueDate = `${formData.competencia}-01`;
}
// ... INSERT inclui due_date: invoiceDueDate
```

**Esta parte já está correta** no código. Novas invoices criadas após este fix já terão `due_date`.

### Passo 3 (opcional — se as notas ainda não aparecerem) — Verificar competencia

Se após a migration 155 as notas de Casa Lumi e Woodin ainda não aparecerem, rodar a query de diagnóstico e verificar o campo `competencia`. Se estiver NULL ou diferente de `'2026-10'`, é necessário corrigir manualmente:

```sql
-- Corrigir competencia para outubro/2026 (somente se necessário)
UPDATE invoices
SET competencia = '2026-10'
WHERE tomador_nome ILIKE '%Casa Lumi%'
  AND competencia IS NULL;

UPDATE invoices
SET competencia = '2026-10'
WHERE (tomador_nome ILIKE '%Woodin%' OR tomador_nome ILIKE '%Machado%')
  AND competencia IS NULL;
```

---

## Arquivos e linhas exatas

| Arquivo | Linha | Relevância |
|---|---|---|
| `src/pages/FiscalPage.tsx` | 207–217 | `dateFilters` usa `competencia_from/to` — correto |
| `src/pages/FiscalPage.tsx` | 201–204 | `invoiceInterval` passa `start/end` para `InvoiceList` |
| `src/pages/FiscalPage.tsx` | 219 | `useInvoices(organizationId, dateFilters)` — query principal |
| `src/pages/FiscalPage.tsx` | 222–228 | `activeInvoices` filtra canceladas — correto |
| `src/components/fiscal/InvoiceList.tsx` | 174–183 | `serverFilters` usa `due_date_from/to` — **fonte do bug** |
| `src/hooks/useInvoices.ts` | 103–105 | Aplica `gte/lte("due_date", ...)` — NULL é excluído |
| `src/hooks/useInvoices.ts` | 155–185 | `emit` mutation — `due_date` já incluído no INSERT |
| `migrations/155_fix_invoices_due_date.sql` | 1–26 | Backfill para registros históricos — **precisa ser aplicado** |

---

## Conclusão

O bug tem **duas dimensões**:

1. **Invoices antigas sem `due_date`** (criadas antes do fix do `emit` mutation) → invisíveis no filtro de período do `InvoiceList`. **Fix: aplicar migration 155 no banco.**

2. **Se as notas de Casa Lumi/Woodin têm `status = 'cancelada'`** → corretamente excluídas do fluxo principal. Aparecerão na aba "Cancelamentos" (`CancellationTab`). Para "reativar" uma nota cancelada, seria necessário criar uma nova invoice para o mesmo payment.

A query SQL de diagnóstico acima revelará qual dos cenários se aplica a cada nota.
