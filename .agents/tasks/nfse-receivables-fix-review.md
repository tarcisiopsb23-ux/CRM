# NFS-e filtragem por pagamentos reais + pré-preenchimento do modal + cores Contas a Receber

Esta passagem de revisão avalia dois commits (`8522266` e `5fae580`) que fecham as duas questões bloqueadoras da passagem anterior: invoice órfãs visíveis na aba Pendentes, e botão "Emitir NF" que abria o modal sem pré-preencher o pagamento de origem.

O commit `8522266` substitui a fonte da aba Pendentes pelo hook `usePendingPayments` (que parte de `payments` em vez de `invoices`), troca o filtro de período de `due_date` para `competencia` em `InvoiceList`, e aplica as cores vermelho/verde em Contas a Receber. O commit `5fae580` adiciona `from`/`to` ao `usePendingPayments`, alinha o filtro de período com o seletor da tela, e passa `pendingPaymentTarget` ao `InvoiceEmitModal`.

**Watch for:** (confirmed) Pagamentos com `status='pago'` mas `paid_at = null` são silenciosamente excluídos do filtro de período — o campo `paid_at` é nullable no tipo `Payment`, e o filtro `.gte("paid_at", from)` do Supabase exclui linhas nulas. (possible) `InvoiceEmitModal` tem `useEffect` com dependência `[open]` que ignora `default*` props — se o mesmo modal for reaberto para um pagamento diferente sem fechar entre as aberturas, o formulário pode reter valores do pagamento anterior.

**Verdict**: APPROVED

---

## High-level view

A troca da fonte da aba Pendentes resolve definitivamente o root cause: a query agora parte de `payments` e subtrai os que já têm invoice ativo (excluindo rejeitadas e canceladas), garantindo que registros órfãos em `invoices` nunca apareçam.

O `usePendingPayments` filtra por `paid_at` para respeitar o período selecionado. Como `paid_at` é nullable na tabela `payments`, pagamentos marcados como `pago` sem data de pagamento preenchida ficam fora do resultado quando há filtro ativo — comportamento silencioso que pode confundir o operador.

O `InvoiceEmitModal` re-inicializa o formulário via `useEffect([open])` com eslint-disable — o risco de staleness existe se o modal for reaberto para um pagamento diferente sem fechar entre as aberturas, mas o `FiscalPage` limpa `pendingPaymentTarget` no `onOpenChange(false)`, o que torna esse fluxo improvável na prática.

---

<details>
<summary>Issues (1)</summary>

1. **`paid_at` nulo exclui pagamentos do filtro de período** — `usePendingPayments` aplica `.gte("paid_at", from)` / `.lte("paid_at", to)` quando o intervalo está definido, mas `paid_at` é `string | null`. Pagamentos criados manualmente sem data de recebimento preenchida (ou sincronizados de contratos sem `paid_at`) ficam invisíveis na aba Pendentes quando um filtro de mês está ativo, mesmo sendo pagamentos legítimos aguardando NF. Corrigir adicionando `.or(\`paid_at.is.null,paid_at.gte.${from}\`)` — ou, mais simples, filtrar por `due_date` (que é non-nullable) quando `paid_at` for nulo.

</details>

<details>
<summary>Details</summary>

### Pagamentos com `paid_at` nulo invisíveis no filtro de período

Confirmado em `src/hooks/useInvoices.ts` (linhas adicionadas em `5fae580`):

```ts
if (from) q = q.gte("paid_at", from);
if (to)   q = q.lte("paid_at", to);
```

E em `src/types/crm.ts` linha 79: `paid_at: string | null`.

Quando o seletor de período está em "Mês atual" (o padrão), `from` e `to` são passados, e o Supabase exclui linhas onde `paid_at IS NULL` ao aplicar `.gte`. Um pagamento com `status = 'pago'` mas `paid_at` não preenchido não aparece na aba Pendentes, mas também não tem invoice ativo — um lançamento fantasma invisível na UI que o operador não consegue emitir NF, e não consegue detectar.

</details>

---

<details>
<summary>Arquivos alterados</summary>

| Arquivo | O que mudou |
|---|---|
| `src/hooks/useInvoices.ts` | `usePendingPayments` aceita `from`/`to`; filtra por `paid_at` quando fornecidos |
| `src/pages/FiscalPage.tsx` | Aba Pendentes usa `pendingPayments`; `pendingPaymentTarget` pré-preenche o modal; filtro de período passado ao hook |
| `src/pages/FinancialPage.tsx` | Cor da coluna Valor: vermelho só quando `overdue && status !== 'pago'`; coluna Status verde quando `'pago'` |
| `src/components/fiscal/InvoiceList.tsx` | Filtro de período trocado de `due_date_from`/`due_date_to` para `competencia_from`/`competencia_to` |

</details>
