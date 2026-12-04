# Botão Alterar para pagamentos recebidos e exclusão de canceladas nas NFS-e

Dois problemas foram corrigidos: lançamentos com `status = 'pago'` exibiam o botão "Receber" (ação inadequada), e a aba de NFS-e mostrava notas canceladas junto às pendentes/emitidas. A correção bifurca o botão de ação na tabela de recebíveis com base no status e cria um `activeInvoices` que exclui os três status de cancelamento antes de alimentar as abas principais do `FiscalPage`. As regras de autorização para a ação de alteração exigem PIN e, para manager/admin, uma segunda pessoa via autorização remota.

Watch for (confirmed): O callback dentro de `requirePinAlterar` chama `setEditRow`/`setEditForm` — o dialog de edição abre via `open={!!editRow}` após o PIN ser confirmado, não diretamente pelo callback; o fluxo funciona mas o acionamento é indireto e pode ser difícil de rastrear. (confirmed): Os três `extraFilter` inline no JSX repetem o array de strings de cancelamento sem usar `CANCEL_STATUSES`, que já existe no mesmo arquivo — quatro locais para manter em sincronia.

**Verdict**: APPROVED

---

## High-level view

O botão de ação da linha de recebíveis bifurca em `p.status === "pago"`: não-pagos continuam com "Receber"; pagos recebem "Alterar", desabilitado para roles abaixo de manager. A proteção de dupla pessoa usa uma segunda instância de `usePinConfirm` com `requireSecondPerson`, que remove a aba PIN local para manager e admin no `PinAuthDialog`, forçando autorização remota. Owner mantém acesso à aba PIN local.

O filtro de canceladas no módulo fiscal opera em dois níveis: `activeInvoices` (memo em `FiscalPage`) exclui os três status de cancelamento para `pendingInvoices`, stats e `noPdfInvoices`; e `extraFilter` é injetado nas três instâncias de `InvoiceList` (Autorizadas, Processando, Rejeitadas) como barreira client-side para quando o seletor interno de status estiver em "Todos". `CancellationTab` tem query Supabase independente (`invoices_cancellations`) e não consome `activeInvoices`.

---

<details>
<summary>Issues (2)</summary>

1. **`eslint-disable-line react-hooks/exhaustive-deps` desnecessário** — `CANCEL_STATUSES` é definida fora do componente como `const` de módulo; não é dependência do `useMemo`. O comentário de supressão mascara avisos de lint reais futuros. Remover o comentário ou mover `CANCEL_STATUSES` para fora do escopo do componente.

2. **`extraFilter` duplica literais de status sem referenciar `CANCEL_STATUSES`** — O array `["cancelada", "cancelamento_pendente", "cancelamento_erro"]` aparece literalmente em três `extraFilter` inline no JSX de `FiscalPage`, além do `Set` `CANCEL_STATUSES` no mesmo arquivo. Um novo status de cancelamento exigiria quatro alterações. Converter `CANCEL_STATUSES` para array e referenciar nos `extraFilter`.

</details>

---

<details>
<summary>Details</summary>

### Bifurcação Receber / Alterar na tabela de recebíveis

O ternário `p.status === "pago"` garante exclusividade: os dois botões nunca aparecem simultaneamente. `canAlterPaid` é computado a partir de `useAuth().role` com os três roles permitidos via `includes`. O `title` no botão desabilitado expõe a razão para o usuário sem precisar de outro elemento visual.

A separação em `pinPropsAlterar` / `requirePinAlterar` evita contaminar o título e a descrição do `PinAuthDialog` existente (`pinProps`), que já é usado para exclusão de despesas e outras ações na mesma página. O callback passado a `requirePinAlterar` chama `setEditRow(...)` e `setEditForm(...)`, que disparam o `Dialog open={!!editRow}` — o PIN é exigido *antes* de o formulário de alteração aparecer. `<PinAuthDialog {...pinPropsAlterar} requireSecondPerson />` está presente no JSX (confirmed, linha ~2851).

### `requireSecondPerson` no PinAuthDialog

`requireSecondPerson` modifica `hasRole`: para manager e admin recebe `false`, forçando `tab = "remote"` e ocultando a aba PIN local. O `defaultValue` do `<Tabs>` usa `tab`, então o comportamento é determinístico sem lógica adicional no dialog.

### Exclusão de canceladas nas abas de NFS-e

`activeInvoices` cobre todos os derivados calculados em `FiscalPage` (`pendingInvoices`, `stats`, `noPdfInvoices`). O `extraFilter` nas instâncias de `InvoiceList` cobre o caso em que o filtro server-side (`statusFilter`) está em "all" no seletor interno do componente. Para a aba Rejeitadas, o `extraFilter` é composto com o filtro de `notaas_id` já existente via `&&`.

O problema de manutenção: `CANCEL_STATUSES` como `Set` já existe no mesmo arquivo mas não é reutilizada nos `extraFilter`, conforme apontado no Issue #2.

</details>

---

<details>
<summary>Arquivos alterados</summary>

- `src/pages/FinancialPage.tsx` — bifurcação Receber/Alterar por status, segunda instância de PinAuthDialog com `requireSecondPerson`
- `src/pages/FiscalPage.tsx` — `activeInvoices` excluindo canceladas, `extraFilter` nas três abas de InvoiceList
- `src/components/shared/PinAuthDialog.tsx` — prop `requireSecondPerson`, lógica de `hasRole` ajustada, mensagem de aba remota contextual

</details>
