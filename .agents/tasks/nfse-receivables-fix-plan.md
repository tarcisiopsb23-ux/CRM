# Implementation Plan — NFS-e / Contas a Receber Fix

## Contexto de build e teste

- **Build:** `npm run build` (Vite + TypeScript)
- **Type-check:** `npx tsc --noEmit`
- **Lint:** `npm run lint`
- **Testes unitários:** `npm test` (vitest)
- Verificar cada item com `npx tsc --noEmit` para confirmar que o TypeScript compila sem erros.

---

## Análise do root cause — Problema 1 (NFS-e)

### Por que Cantinho do Churrasco / Maria Clara aparecem

A aba **Pendentes** em `FiscalPage.tsx` deriva seus dados de `allInvoices` → `activeInvoices` → `pendingInvoices`.
`allInvoices` vem do hook `useInvoices`, que simplesmente busca todas as invoices da tabela `invoices` para a `organization_id` no período de competência (`competencia_from` / `competencia_to`).
Não há nenhuma restrição que exija que o invoice tenha um `payment_id` válido. Portanto, registros antigos/órfãos com `status='pendente'` aparecem mesmo que o pagamento correspondente não exista mais em `payments`.

### Por que Casa Lumi / Woodin não aparecem nas abas Processando/Autorizadas

As abas **Processando** e **Autorizadas** usam o componente `InvoiceList`, que aplica o filtro de período via `due_date_from` / `due_date_to` (campo `due_date` da tabela `invoices`).
Esses dois contratos foram criados num período em que o preenchimento de `due_date` era inconsistente — a migration `155_fix_invoices_due_date.sql` já está aberta no editor, indicando que esses registros têm `due_date = null` ou com data fora do período.
Quando `due_date` está nulo, o filtro `.gte("due_date", ...)` do Supabase exclui a linha.
Resultado: os invoices existem no banco mas ficam invisíveis na UI.

### Abordagem escolhida: Abordagem 1 + correção do filtro de período em InvoiceList

**Abordagem 1** (filtrar `allInvoices` para exibir só os com `payment_id` ativo) é a que causa menos refactoring:
- A fonte de dados (`useInvoices`) não muda.
- Apenas a lógica de filtragem client-side em `FiscalPage.tsx` é ajustada.
- Não exige nova query nem join extra.

Para o problema de `due_date` nulo, o `InvoiceList` precisa usar `competencia` como campo de filtro de período (como já faz `useInvoices` com `competencia_from`/`competencia_to`) em vez de `due_date_from`/`due_date_to`, de forma que invoices com `due_date = null` também sejam retornadas.

---

## Plano

- [ ] 1. **Corrigir o filtro de período no `InvoiceList` para usar `competencia` em vez de `due_date`**

  Atualmente `InvoiceList` monta os filtros de servidor com `due_date_from`/`due_date_to`, o que exclui invoices com `due_date = null` (ex: Casa Lumi, Woodin). A solução é usar `competencia_from`/`competencia_to` (já suportados por `useInvoices`) — igual ao que `FiscalPage` já faz para `allInvoices`.

  **Mudança:** Em `InvoiceList.tsx`, dentro do `useMemo` que monta `serverFilters` (linhas ~176-181), substituir:
  ```ts
  // Antes
  ...(periodInterval ? { due_date_from: format(periodInterval.start, "yyyy-MM-dd") } : {}),
  ...(periodInterval ? { due_date_to:   format(periodInterval.end,   "yyyy-MM-dd") } : {}),
  ```
  Por:
  ```ts
  // Depois
  ...(periodInterval ? { competencia_from: format(periodInterval.start, "yyyy-MM") } : {}),
  ...(periodInterval ? { competencia_to:   format(periodInterval.end,   "yyyy-MM") } : {}),
  ```

  Isso garante que invoices com `due_date = null` mas com `competencia` válida apareçam nas abas Processando e Autorizadas.

  **Arquivos:** `c:\automacoes\CRM\src\components\fiscal\InvoiceList.tsx`

  **Verificar:** `npx tsc --noEmit` — zero erros. Abrir NFS-e → aba Autorizadas com filtro "Mês atual": Casa Lumi e Woodin devem aparecer.

---

- [ ] 2. **Filtrar a aba Pendentes do NFS-e para mostrar apenas invoices com `payment_id` ativo em `payments`**

  O hook `usePendingPayments` já existe em `useInvoices.ts` mas nunca é chamado em `FiscalPage.tsx`. A aba Pendentes exibe diretamente `pendingInvoices` (invoices com `status='pendente'`), sem cruzar com a tabela `payments`.

  **Estratégia:** Importar e chamar `usePendingPayments` em `FiscalPage.tsx`. Em vez de mostrar `pendingInvoices` (invoices pendentes), mostrar os pagamentos retornados por `usePendingPayments` — que já garante que: (a) o pagamento existe em `payments`, (b) não tem invoice ativo. Adaptar o render para usar os campos do tipo `Payment & { clients?: ... }` em vez de `Invoice`.

  **Mudanças detalhadas em `FiscalPage.tsx`:**

  a. Adicionar import do hook (já existe em `useInvoices.ts`, apenas importar):
  ```ts
  import { useInvoices, usePendingPayments } from "@/hooks/useInvoices";
  ```

  b. Após a linha `const { data: allInvoices = [], ... } = useInvoices(...)`, adicionar:
  ```ts
  const { data: pendingPayments = [], isLoading: loadingPendingPayments } = usePendingPayments(organizationId);
  ```

  c. Remover (ou não usar) a variável `pendingInvoices` para a aba Pendentes. Os stats de `pendentes` no card devem usar `pendingPayments.length`.

  d. Na aba Pendentes (TabsContent `value="pendentes"`), substituir o render de `pendingInvoices.map(inv => ...)` por `pendingPayments.map(p => ...)`, adaptando os campos:
  - `tomador_nome` → `p.clients?.company ?? p.clients?.name ?? p.description`
  - `competencia` → derivar de `p.due_date` com `format(parseISO(p.due_date), "MM/yyyy")`
  - `valor_servico` → `p.value`
  - Substituir botão "Enviar" (que enviava a invoice existente) por botão "Emitir NF" que abre o `InvoiceEmitModal` pré-preenchido com o `payment_id`

  e. O `emitModalOpen` / `editTarget` já existem; ao clicar em "Emitir NF" para um pagamento pendente, basta abrir `InvoiceEmitModal` passando `defaultPaymentId={p.id}`.

  **Arquivos:** `c:\automacoes\CRM\src\pages\FiscalPage.tsx`

  **Verificar:** `npx tsc --noEmit` — zero erros. Abrir aba Pendentes: Cantinho do Churrasco e Maria Clara não devem aparecer; apenas pagamentos reais sem invoice ativo devem aparecer.

---

- [ ] 3. **Corrigir cor da coluna Valor em Contas a Receber: vermelho só quando aberto E vencido**

  Em `FinancialPage.tsx`, linha ~1722 (dentro de `receivablesForPeriod.map`), a célula de valor é:
  ```tsx
  <TableCell className={`text-right font-semibold ${overdue ? "text-red-500" : "text-emerald-600"}`}>
  ```
  O `overdue` é calculado como `parseISO(p.due_date) < new Date()`, sem considerar se o pagamento já foi recebido. Isso faz com que um pagamento pago com vencimento passado apareça em vermelho, quando deveria ser verde.

  **Mudança:** Alterar a expressão da classe para:
  ```tsx
  <TableCell className={`text-right font-semibold ${p.status === "pago" ? "text-emerald-600" : overdue ? "text-red-500" : "text-emerald-600"}`}>
  ```
  Simplificando: vermelho somente se `overdue && p.status !== "pago"`.

  **Arquivos:** `c:\automacoes\CRM\src\pages\FinancialPage.tsx` — linha ~1722

  **Verificar:** `npx tsc --noEmit` — zero erros. Em Contas a Receber, pagamentos pagos com vencimento passado devem aparecer com valor em verde.

---

- [ ] 4. **Colorir a coluna Status com verde quando `status === "pago"`**

  Na mesma seção `receivablesForPeriod.map` de `FinancialPage.tsx`, linha ~1725, a célula de status é:
  ```tsx
  <TableCell className="capitalize">{p.status}</TableCell>
  ```
  Não há diferenciação visual por status.

  **Mudança:** Substituir por:
  ```tsx
  <TableCell
    className={`capitalize ${p.status === "pago" ? "text-emerald-600 font-medium" : ""}`}
  >
    {p.status}
  </TableCell>
  ```

  **Arquivos:** `c:\automacoes\CRM\src\pages\FinancialPage.tsx` — linha ~1725

  **Verificar:** `npx tsc --noEmit` — zero erros. Pagamentos com status "pago" devem exibir o texto em verde na listagem de Contas a Receber.

---

## Ordem de dependências

- Item 1 e item 2 são independentes entre si (tocam arquivos diferentes).
- Itens 3 e 4 são independentes de 1 e 2 (arquivo diferente).
- Itens 3 e 4 podem ser feitos em sequência na mesma edição de `FinancialPage.tsx`.
- Ordem sugerida: 1 → 2 → 3+4 (agrupar 3 e 4 numa única edição de `FinancialPage.tsx`).

## Observações finais

- O hook `usePendingPayments` (item 2) retorna `Payment & { clients? }`, então os campos são diferentes de `Invoice`. O coder deve verificar o tipo `Payment` em `src/types/crm.ts` antes de mapear os campos no render da aba Pendentes.
- A migration `155_fix_invoices_due_date.sql` (já aberta) pode resolver na raiz o problema de `due_date` nulo. Se essa migration for executada antes do deploy do item 1, os invoices de Casa Lumi/Woodin já passarão pelo filtro de `due_date` existente. O item 1 é uma correção defensiva independente: mesmo com a migration rodando, o `competencia` é o campo canônico para filtrar NFS-e no período.
