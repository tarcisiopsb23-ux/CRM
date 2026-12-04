# Investigação: Lançamentos Financeiros do Contrato Assinado

**Data:** 2025  
**Workspace:** `c:\automacoes\CRM`  
**Status:** Causa raiz identificada

---

## Resumo (resposta direta)

O sistema possui **dois módulos de contrato paralelos e desconectados**. O novo módulo (v2), usado pelo `ContractGenerator`, salva o cronograma de pagamento em `contract_payment_schedule` mas **nunca cria linhas na tabela `payments`** — que é o que alimenta a aba "Pagamentos" do cliente e as "Contas a Receber" do financeiro. Ao assinar um contrato v2, a função `confirm_contract_signature` apenas muda o `status` das linhas do cronograma de `previsto` → `pendente` dentro de `contract_payment_schedule`, sem jamais propagar para `payments`. Portanto, as 12 parcelas existem na base de dados (em `contract_payment_schedule`), mas são invisíveis para todos os módulos financeiros que leem de `payments`.

---

## Evidências

### 1. Dois sistemas de contrato coexistem

**Módulo legado** (`contracts` + `payments`):
- Tabela: `contracts` (legado)
- Lançamentos gerados em: `payments`
- Criado por: formulário na `ClientsPage.tsx` → `useCreateContract` → `generatePayments()`
- Exibição: `ContractDetailPage.tsx` → filtra `payments` por `contract_id`

**Módulo v2** (`contracts_v2` + `contract_payment_schedule`):
- Tabela: `contracts_v2` (migration `00201_contract_system.sql`)
- Cronograma: `contract_payment_schedule` (idem)
- Criado por: `ContractGenerator.tsx` → `useContracts().createContract()` → insere em `contracts_v2` + `contract_payment_schedule`
- **NUNCA** insere em `payments`

### 2. A assinatura não cria lançamentos financeiros

**`confirm_contract_signature` (migration `111_register_signature_and_lancamentos.sql`, linha 230):**
```sql
-- Ativa lançamentos: previsto → pendente
UPDATE public.contract_payment_schedule
SET    status = 'pendente'
WHERE  contract_id = p_contract_id
AND    (status = 'previsto' OR status IS NULL);
```
Apenas muda o `status` dentro de `contract_payment_schedule`. Não toca em `payments`.

**`useContractSecurity.confirmSignature` (`src/hooks/useContractSecurity.ts`, linha 196):**
```typescript
const { data, error } = await supabase.rpc("confirm_contract_signature", { ... });
// → chama apenas a RPC acima; nenhuma inserção em payments
```

**`useContractSecurity.registerSignature` (`src/hooks/useContractSecurity.ts`, linha 245):**
```typescript
const { data, error } = await supabase.rpc("register_contract_signature", { ... });
// → apenas salva signed_date e signed_contract_number; não muda nenhum status
```

### 3. A aba "Pagamentos" lê de `payments`, não de `contract_payment_schedule`

**`ClientsPage.tsx`, linha ~2039:**
```typescript
const clientPayments = (paymentsQuery.data ?? [])
  .filter(p => p.client_id === viewing.id)
  .sort((a, b) => String(a.due_date).localeCompare(String(b.due_date)));
```
`paymentsQuery` é `usePayments(organizationId)` → `supabase.from("payments")`.

### 4. "Contas a Receber" do financeiro lê de `payments`

**`FinancialPage.tsx`, linha ~186:**
```typescript
const receivables = (payments.data ?? []).filter(
  (p) => p.status !== "pago" && p.status !== "cancelado"
);
```
Idem — só lê `payments`.

### 5. `useContractReceivablesSync` é código morto para contratos v2

**`src/hooks/useContractReceivablesSync.ts`** — definido mas nunca chamado de nenhum componente ou página. Mesmo que fosse chamado, ele lê da tabela `contracts` (legada), filtra status `ativo`/`suspenso` (não `assinado`), e só gera pagamentos para os próximos 3-4 meses. Contratos v2 nunca aparecem nessa tabela.

### 6. O módulo legado SÍ gera `payments` na criação

**`ClientsPage.tsx`, linhas ~2290-2340:**
```typescript
const created = await createContract.mutateAsync({ ... }); // cria em contracts (legado)
// ...
const drafts = generatePayments({
  contractId: savedContractId,
  durationMonths: duration,
  // ...
});
for (const draft of drafts) {
  await supabase.from("payments").insert({ ...draft, organization_id, client_id });
}
```
A função `generatePayments` (`src/lib/contracts/generatePayments.ts`) gera `durationMonths` linhas na tabela `payments` com `status: 'pendente'`.

### 7. Por que aparecem apenas 2 entradas no "Pagamentos"

As 2 entradas visíveis (1 pendente, 1 pago) provavelmente são de um contrato **legado** anterior do mesmo cliente, não do contrato v2 recém-assinado. O heurístico em `useFinancial.create` (`src/hooks/useFinancial.ts`, linhas 43-55) marca o **primeiro** pagamento inserido para um `contract_id` como `status: "pago"` automaticamente:
```typescript
if ((existing ?? []).length === 0) {
  status = "pago";
  paid_at = new Date().toISOString();
}
```
Isso explica o padrão 1 pago + N pendentes observado.

### 8. Nenhum trigger de banco conecta `contract_payment_schedule` a `payments`

Pesquisa em todas as migrations (`migrations/*.sql`) não encontrou nenhum trigger `AFTER INSERT/UPDATE` em `contracts_v2` ou `contract_payment_schedule` que produza linhas em `payments`.

---

## Mapa do fluxo atual (defeituoso)

```
ContractGenerator.tsx
  └─ useContracts().createContract()
       ├─ INSERT contracts_v2                ✅ criado
       └─ INSERT contract_payment_schedule   ✅ criado (12 linhas)

confirmSignature (4 olhos)
  └─ RPC confirm_contract_signature
       └─ UPDATE contract_payment_schedule
            SET status = 'pendente'          ✅ ativado
       
       ❌ NÃO insere em payments

ClientsPage / FinancialPage / ReportsPage
  └─ usePayments() → SELECT * FROM payments  ← 0 registros do contrato v2
       └─ "Pagamentos do cliente": 0 linhas
       └─ "Contas a Receber": 0 linhas
```

---

## Conclusões

| # | Problema | Localização |
|---|----------|-------------|
| 1 | `confirm_contract_signature` não propaga `contract_payment_schedule` → `payments` | `migrations/111_register_signature_and_lancamentos.sql` (RPC no banco) |
| 2 | Nenhuma função frontend cria `payments` a partir de contratos v2 | (ausente em todo o codebase) |
| 3 | `useContractReceivablesSync` não é invocado em nenhum lugar | `src/hooks/useContractReceivablesSync.ts` |
| 4 | O `useContractReceivablesSync` lê de `contracts` (legado), não `contracts_v2` | `src/hooks/useContractReceivablesSync.ts`, linha ~130 |

---

## Recomendações de correção

### Opção A — Correção no banco (recomendada)

Modificar a RPC `confirm_contract_signature` em uma nova migration para, após atualizar `contract_payment_schedule`, inserir as linhas correspondentes em `payments`:

```sql
-- Dentro de confirm_contract_signature, após UPDATE contract_payment_schedule:
INSERT INTO public.payments (
  organization_id,
  client_id,
  contract_id,
  description,
  value,
  due_date,
  status,
  metadata
)
SELECT
  v_contract.organization_id,
  v_contract.client_id,
  p_contract_id,
  COALESCE(cps.period_label, 'Contrato • ' || v_contract.title),
  cps.amount,
  cps.due_date,
  'pendente',
  jsonb_build_object(
    'source', 'contract_v2',
    'contract_payment_schedule_id', cps.id,
    'line_type', cps.line_type
  )
FROM public.contract_payment_schedule cps
WHERE cps.contract_id = p_contract_id
  AND cps.status = 'pendente'
  AND cps.due_date IS NOT NULL
ON CONFLICT DO NOTHING;
```

**Arquivo a criar:** `migrations/bank_b_add_contract_v2_to_payments.sql` (migration individual)  
**Arquivo a atualizar:** `migrations/111_register_signature_and_lancamentos.sql` (nova versão da RPC)

### Opção B — Correção no frontend

Modificar `useContractSecurity.confirmSignature` em `src/hooks/useContractSecurity.ts` para, após chamar a RPC com sucesso, buscar o cronograma ativado e inserir as linhas em `payments` via `useFinancial`:

```typescript
// Após result.success:
const { data: scheduleLines } = await supabase
  .from("contract_payment_schedule")
  .select("*")
  .eq("contract_id", contractId)
  .eq("status", "pendente");

const contract = await supabase
  .from("contracts_v2")
  .select("client_id, title, organization_id")
  .eq("id", contractId)
  .single();

for (const line of scheduleLines ?? []) {
  await supabase.from("payments").insert({
    organization_id: contract.data!.organization_id,
    client_id:       contract.data!.client_id,
    contract_id:     contractId,
    description:     line.period_label || `Contrato • ${contract.data!.title}`,
    value:           line.amount,
    due_date:        line.due_date,
    status:          "pendente",
    metadata: { source: "contract_v2", schedule_id: line.id, line_type: line.line_type },
  });
}
```

**Arquivo a modificar:** `src/hooks/useContractSecurity.ts`, função `confirmSignature`

### Opção C — Corrigir `useContractReceivablesSync` para v2 (opção mais abrangente)

Reescrever `src/hooks/useContractReceivablesSync.ts` para ler de `contract_payment_schedule` + `contracts_v2` (além de `contracts`) e invocá-lo após confirmar assinatura. Exige sincronizar também contratos já assinados retroativamente.

---

### Decisão recomendada

**Opção A** é a mais robusta: a lógica fica centralizada no banco, é executada atomicamente na mesma transação que confirma a assinatura, e não depende de o browser completar múltiplas requisições. Uma migration nova deve:

1. Recriar `confirm_contract_signature` com o INSERT em `payments` adicional
2. Fazer um backfill para contratos já assinados que não têm `payments` correspondentes
3. Criar migration individual `bank_b_add_*` para atualizar bancos existentes

**Arquivos a modificar:**
- `migrations/111_register_signature_and_lancamentos.sql` — recriar a RPC (ou nova migration)
- `src/hooks/useContractSecurity.ts` — invalidar query `payments` após confirmação bem-sucedida
- `src/hooks/useContractReceivablesSync.ts` — adaptar para v2 se mantido ativo
