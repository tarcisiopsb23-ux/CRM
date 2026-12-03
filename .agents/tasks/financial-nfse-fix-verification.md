# Verificação — financial-nfse-fix (revisão de achados)

## Achado corrigido

**InvoiceList não exclui canceladas no servidor** — ao selecionar "Todos os status" no dropdown das abas Autorizadas, Processando ou Rejeitadas, o servidor retornava `cancelada`, `cancelamento_pendente` e `cancelamento_erro` pois não havia filtro de exclusão.

## Alterações realizadas

| Arquivo | Alteração |
|---|---|
| `src/pages/FiscalPage.tsx` | Adicionado `extraFilter` em três instâncias de `<InvoiceList>`: Processando, Autorizadas e Rejeitadas — exclui client-side os status `cancelada`, `cancelamento_pendente` e `cancelamento_erro`. Na aba Rejeitadas o extraFilter foi combinado com a condição pré-existente `!!inv.notaas_id`. |

## Resultado do `npx tsc --noEmit`

Saída: sem erros (exit code 0).

## Observações

- A `CancellationTab` tem query própria independente e não é afetada.
- O `activeInvoices` memo existente em `FiscalPage.tsx` (stats, pendingInvoices, noPdfInvoices) foi mantido intocado — já estava correto.
- As alterações anteriores (FinancialPage botão Alterar com PIN, FiscalPage activeInvoices) estavam implementadas corretamente nos commits 6a601fd e a9e73e5.
