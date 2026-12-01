# Implementation Plan — Financial Filter Bugs

**Workspace:** `c:\automacoes\CRM`  
**Date:** 2026-10  
**Status:** Ready for implementation

---

## Context Summary

Findings from codebase exploration:

| File | Key detail |
|------|-----------|
| `src/pages/FinancialPage.tsx` line 186 | `receivables` = payments filtered only by status; NO date range filter applied |
| `src/pages/FinancialPage.tsx` lines 1654–1740 | Receivables tab renders `{receivables.map(...)}` — no `selectedRange` applied |
| `src/pages/FiscalPage.tsx` | Embedded in `<TabsContent value="nfse">` via `<FiscalPage embedded />` |
| `src/pages/FiscalPage.tsx` line `const [period, setPeriod] = useState<PeriodKey>("current")` | Default period is "current" (current month) — **correct** |
| `src/pages/FiscalPage.tsx` `dateFilters` memo | Produces `due_date_from` / `due_date_to` from `interval.from/to` |
| `src/hooks/useInvoices.ts` `useInvoices` query | Applies `q.gte("due_date", due_date_from)` and `q.lte("due_date", due_date_to)` |
| `src/hooks/useFinancial.ts` `create` mutation lines 88–105 | Creates invoice with `due_date: input.due_date` — **correct** |
| `src/hooks/useInvoices.ts` `emit` mutation ~line 155 | Creates invoice **without `due_date`** — leaves it NULL |
| `migrations/019_add_due_date_to_invoices.sql` | Backfills `due_date` from `payments.due_date` (via `payment_id`) or from `competencia` |
| `migrations/bank_b_add_contract_v2_payments_sync.sql` | `confirm_contract_signature` inserts payments but does **NOT** create invoices — those are created by `useFinancial.create` when the user manually registers a payment, not at contract-signing time |
| `src/components/fiscal/CancellationTab.tsx` | Queries `status IN ('cancelamento_pendente','cancelamento_erro','cancelada')` directly — no `due_date` filter; this is independent of `FiscalPage` |

---

## Bug 1 — "Mês Atual" mostra lançamentos de todos os meses

### Root cause

`receivables` (line 186) is the single source of truth for the Contas a Receber tab. It is defined as:

```typescript
// line 186
const receivables = (payments.data ?? []).filter(
  (p) => p.status !== "pago" && p.status !== "cancelado"
);
```

The `selectedRange` state (driven by the `PeriodSelector`) is used for dashboard KPIs and cash-flow charts, but is **never applied to the `receivables` array** that feeds the tab. So when the period is "Mês atual" (October 2026), `receivables` still contains every pending payment from all months.

The fix is to add a derived array — call it `receivablesForPeriod` — that applies `selectedRange` to `receivables`, and use it inside `TabsContent value="receivables"` while keeping the unfiltered `receivables` for the KPI cards (`pendingReceivablesTotal`, `overdueReceivablesTotal`) which intentionally show all-time pending totals.

### Design decision

Keep `receivables` (all pending, unfiltered) for KPI cards. Create `receivablesForPeriod` (filtered by `due_date` within `selectedRange`) for the tab table. This matches the existing pattern: KPI "Contas a receber" on the dashboard shows the total backlog, while the tab should reflect the selected period. A clear "Mostrando vencimentos em …" label will be added under the tab card header.

---

## Bug 2 — NFS-e mostra lançamentos errados

### Root cause

The filter `due_date_from` / `due_date_to` is applied via `q.gte("due_date", ...)` / `q.lte("due_date", ...)` in `useInvoices`. Any invoice with `due_date IS NULL` is excluded by these filters in PostgreSQL (NULLs never satisfy `>=` or `<=`). 

There are two sources of NULL `due_date` in invoices:
1. Invoices created by the `emit` mutation in `useInvoices.ts` (the "Emitir NFS-e" button) do not include `due_date` in the INSERT.
2. Invoices created by `useFinancial.create` (automatic invoice on payment creation) DO include `due_date` correctly.

When `due_date IS NULL`, invoices fall outside every date window and disappear from every filtered view. The "Pendentes" tab becomes empty because the WHERE clause excludes them. Cancelled/deleted statuses are never shown in the current tabs (they're excluded by status-based sub-tabs), so that symptom is a side-effect of the same root: if `due_date IS NULL`, even real "emitida" entries vanish when the period filter is active.

Fix has two parts:
1. **`useInvoices.ts` emit mutation**: add `due_date` to the invoice INSERT. Derive it from `formData.payment_id` if available (look it up), or fall back to `competencia + "-01"`. This is a best-effort value so it must not block emission.
2. **DB backfill migration**: create a migration that sets `due_date` for all existing invoices where `due_date IS NULL`, using the same logic as migration 019 (from `payments.due_date` via `payment_id`, falling back to `competencia || '-01'`).

---

## Implementation Steps

- [ ] 1. Add `receivablesForPeriod` derived array in `src/pages/FinancialPage.tsx` and use it in the Contas a Receber tab.

  **What:**  
  After the existing `receivables` declaration at line 186, add a `useMemo` that filters it by `due_date` within `selectedRange.from` / `selectedRange.to`. In the `TabsContent value="receivables"` block, replace the two `receivables` usages (the table's `{receivables.map(...)}` at line ~1685, and the `pendingReceivablesTotal` summary card that counts `receivables`) with `receivablesForPeriod` — **only** inside that tab. The KPI cards on the Dashboard and the "Recebimentos futuros / Valores vencidos" lists on the Dashboard already have their own date filters so they are unaffected.

  Exact locations to change:
  - Line ~186: add `receivablesForPeriod` memo after `receivables` declaration.
  - `TabsContent value="receivables"` (~line 1654):
    - The summary card lines 1662-1667: change `kpis.pendingReceivablesTotal` to show `receivablesForPeriod` total. To avoid touching KPI calculation, compute `periodReceivablesTotal` inline as `receivablesForPeriod.reduce((s,p) => s + Number(p.value ?? 0), 0)` — local to that card only.
    - Table body `{receivables.map(...)}` at line ~1685: change to `{receivablesForPeriod.map(...)}`.
    - Add a heading label below the "Contas a Receber" CardHeader title showing `Período: ${format(selectedRange.from, 'MM/yyyy')} → ${format(selectedRange.to, 'MM/yyyy')}` so users know what's filtered.

  **New code to add (after line 186 `const receivables = ...`):**
  ```typescript
  const receivablesForPeriod = useMemo(() => {
    return receivables.filter((p) => {
      const due = safeParseDate(p.due_date);
      if (!isValidDate(due)) return false;
      return due >= selectedRange.from && due <= selectedRange.to;
    });
  }, [receivables, selectedRange]);
  ```

  **Files:** `src/pages/FinancialPage.tsx`  
  **Verify:** `npx tsc --noEmit` in `c:\automacoes\CRM` — zero errors. Confirm `receivablesForPeriod` is used in the tab and `receivables` is still used for dashboard KPIs.

---

- [ ] 2. Fix the `emit` mutation in `useInvoices.ts` to populate `due_date` on new invoices.

  **What:**  
  In the `emit` mutation `mutationFn` in `src/hooks/useInvoices.ts`, at the invoice INSERT (~line 155), add a `due_date` field. The logic:
  - If `formData.payment_id` is set, fetch `payments.due_date` from Supabase for that payment ID **before** the INSERT (a single `.select("due_date").eq("id", formData.payment_id).single()` call).
  - If not found or no `payment_id`, derive from `competencia`: `new Date(formData.competencia + "-01")` formatted as `yyyy-MM-dd`.
  - Pass the result as `due_date` in the INSERT payload.

  This ensures invoices created via the "Emitir NFS-e" button are visible under any date-range filter whose window includes the payment's due date.

  **Exact location:** `src/hooks/useInvoices.ts`, inside `emit` mutation, the `supabase.from("invoices").insert({...})` block (~line 155).

  **Files:** `src/hooks/useInvoices.ts`  
  **Verify:** `npx tsc --noEmit` — zero new errors.

---

- [ ] 3. Create a backfill migration to fix `due_date IS NULL` on existing invoices.

  **What:**  
  Create `migrations/155_fix_invoices_due_date.sql` following the sequential numbering convention (154 was the last migration).

  Content applies the same two-step logic as migration 019:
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

  **Files:** `migrations/155_fix_invoices_due_date.sql` *(already created)*  
  **Verify:** File exists; `npx tsc --noEmit` still passes (pure SQL, no TS impact).

---

- [ ] 4. Verify FiscalPage NFS-e status filtering is correct and confirm no cancelled/deleted invoices appear.

  **What:**  
  Read-only audit step. Confirm by inspection:
  - The "Pendentes" sub-tab in `FiscalPage.tsx` shows only `status === "pendente"` invoices (line: `allInvoices.filter((i) => i.status === "pendente")`). ✓
  - The `stats` object also filters by individual status values. ✓
  - The `CancellationTab` is independent (queries separately with `status IN ('cancelamento_pendente','cancelamento_erro','cancelada')`). ✓
  - `InvoiceList` with `initialStatus="processando"` or `"emitida"` will only show those statuses. ✓
  - `allInvoices` comes from `useInvoices(organizationId, dateFilters)` which queries `invoices` with `gte(due_date)/lte(due_date)`. After step 3 (backfill), NULL due_dates are repopulated, so pendentes created by the "Emitir NFS-e" button will appear. ✓

  If inspection reveals any additional gap (e.g. invoices with both `due_date IS NULL` and `competencia IS NULL`), note it in code comments.

  **Files:** No changes unless a gap is found.  
  **Verify:** Inspect `FiscalPage.tsx` and `useInvoices.ts` to confirm status sub-filters are correct.

---

- [ ] 5. Run TypeScript compile check and commit.

  **What:**
  1. Run `npx tsc --noEmit` (from `c:\automacoes\CRM`) — must produce zero errors.
  2. If errors exist (e.g. type mismatch on `due_date` string vs Date), fix them before committing.
  3. Commit to the current branch with message: `fix(financeiro): filtro mês atual em contas a receber + due_date em invoices`

  **Files:** All modified files from steps 1–3.  
  **Verify:** `npx tsc --noEmit` exits with code 0. `git status` shows only the expected files changed.

---

## File Change Summary

| File | Change | Step |
|------|--------|------|
| `src/pages/FinancialPage.tsx` | Add `receivablesForPeriod` memo; use it in receivables tab table and period summary card | 1 |
| `src/hooks/useInvoices.ts` | Add `due_date` to `emit` mutation INSERT | 2 |
| `migrations/155_fix_invoices_due_date.sql` | Backfill migration — fix NULL due_date em invoices (SQL only) | 3 |

## What NOT to change

- `receivables` declaration itself — it must remain unfiltered for KPI cards.
- `useFinancial.ts` — already correctly sets `due_date` when creating invoices.
- `periodHelpers.ts` — `getPeriodDateRange("mes_atual")` correctly returns start/end of current month.
- `FiscalPage.tsx` `period` state default (`"current"`) — it is correct.
- The `cancelado`/`cancelada` status exclusion logic in `receivables` — already correct.
- Any Bank B migration — per user instruction, Bank B is irrelevant; only Bank A.

## Known Assumption

The `invoices.due_date` column (added by migration 019) exists in the live database. If it does not (migration not yet applied), step 3's migration will both add it and backfill it — but migration 019 already handles that case with `ADD COLUMN IF NOT EXISTS`. This plan assumes 019 has been applied and only the NULL rows need backfilling.
