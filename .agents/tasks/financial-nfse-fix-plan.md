# Implementation Plan — financial-nfse-fix

## Contexto geral

- Projeto: CRM Vite + React + TypeScript + Supabase
- Build: `npm run build` (vite build)
- Lint: `npm run lint`
- Teste: `npm run test` (vitest run)
- Nenhuma alteração de banco de dados é necessária — ambas as correções são 100% de UI/front-end.

---

## CORREÇÃO 1 — Botão "Receber" vira "Alterar" para lançamentos pagos

### Achados de exploração

**Onde fica o botão hoje:**
`src/pages/FinancialPage.tsx`, dentro do `<TabsContent value="receivables">`, tabela que itera `receivablesForPeriod.map((p) => ...)`, aproximadamente nas linhas 1706–1717:

```tsx
<Button size="sm" onClick={() => {
  setReceivePaymentId(p.id);
  setReceivePaymentTotal(p.value);
  setReceivePaymentDesc(p.description);
  setReceivePaymentClientId(p.client_id);
  setReceivePaymentContractId(p.contract_id ?? null);
  setReceiveValue(String(p.value));
  setReceiveDate(p.due_date ? p.due_date.substring(0, 10) : format(new Date(), "yyyy-MM-dd"));
}} disabled={payments.registerPayment.isPending}>
  <Check className="h-4 w-4 mr-1" />
  Receber
</Button>
```

**Como obter o role do usuário logado:**
- `useAuth` já está importado em `src/hooks/useAuth.ts`; ele lê `profile?.role` do `AuthContext`.
- Em `FinancialPage.tsx` NÃO há import de `useAuth` hoje — precisa ser adicionado.
- Campo: `profile.role` (string — valores possíveis: `"owner"`, `"admin"`, `"manager"`, `"member"`, `"viewer"`, …).
- Import: `import { useAuth } from "@/hooks/useAuth";`
- Uso no componente: `const { role } = useAuth();`
- Roles que podem alterar: `["manager", "admin", "owner"]`.

**Infraestrutura de PIN:**
- `usePinConfirm` já está importado e instanciado: `const { pinProps, requirePin } = usePinConfirm();` (linha ~107 do componente).
- `<PinAuthDialog {...pinProps} />` já está no JSX do retorno (última linha antes de `</div>`, linha ~2812).
- Ícone `Pencil` já está importado de `lucide-react` (linha 53 do arquivo).

**Modal de edição de lançamento:**
- O estado `editRow` / `setEditRow` controla o "Dialog: Editar lançamento de receita" (linhas ~2700–2730).
- O estado `editForm` / `setEditForm` preenche os campos do modal.
- Para abrir o modal de edição de um lançamento do tipo receita, basta fazer:
  ```tsx
  setEditRow({ id: p.id, type: "receita", date: p.due_date, category: "Receita", description: p.description, value: p.value, status: p.status });
  setEditForm({ description: p.description, value: String(p.value), due_date: p.due_date ? p.due_date.substring(0, 10) : "" });
  ```

**Regra owner sem segunda pessoa:**
- O `PinAuthDialog` já suporta PIN local (só disponível para roles `manager`, `admin`, `owner`) e autorização remota.
- A regra "owner pode confirmar o mesmo lançamento sem segunda pessoa" é satisfeita pelo próprio `PinAuthDialog`: o proprietário faz o PIN local sem necessitar de outro usuário.
- **Não há nada adicional a implementar para a regra de owner** — o componente já trata isso via `hasRole = PIN_ROLES.includes(profile?.role)`.

---

### Plano de implementação — CORREÇÃO 1

- [ ] **1. Adicionar import de `useAuth` e obter `role` no topo de `FinancialPage`.**

  Após a linha `import { usePermissionForScope } from "@/hooks/usePermissions";` (linha ~14), adicionar:
  ```tsx
  import { useAuth } from "@/hooks/useAuth";
  ```
  Dentro da função `FinancialPage()`, após `const { pinProps, requirePin } = usePinConfirm();` (linha ~108), adicionar:
  ```tsx
  const { role } = useAuth();
  const canAlterPaid = ["manager", "admin", "owner"].includes(role ?? "");
  ```

  **Arquivo:** `src/pages/FinancialPage.tsx`
  **Verificar:** `npm run lint` sem erros novos.

- [ ] **2. Substituir o botão "Receber" pela lógica condicional no `receivablesForPeriod.map`.**

  Localizar o bloco exato (aprox. linha 1706):
  ```tsx
  <Button size="sm" onClick={() => {
    setReceivePaymentId(p.id);
    ...
  }} disabled={payments.registerPayment.isPending}>
    <Check className="h-4 w-4 mr-1" />
    Receber
  </Button>
  ```

  Substituir por:
  ```tsx
  {p.status === "pago" ? (
    <Button
      size="sm"
      variant="outline"
      disabled={!canAlterPaid}
      title={canAlterPaid ? "Alterar lançamento recebido" : "Apenas manager, admin ou owner podem alterar"}
      onClick={() => {
        requirePin(
          "Alterar lançamento recebido",
          "Este lançamento já foi recebido. Confirme seu PIN para editar.",
          async () => {
            setEditRow({
              id: p.id,
              type: "receita",
              date: p.due_date,
              category: "Receita",
              description: p.description,
              value: p.value,
              status: p.status,
            });
            setEditForm({
              description: p.description,
              value: String(p.value),
              due_date: p.due_date ? p.due_date.substring(0, 10) : "",
            });
          }
        );
      }}
    >
      <Pencil className="h-4 w-4 mr-1" />
      Alterar
    </Button>
  ) : (
    <Button size="sm" onClick={() => {
      setReceivePaymentId(p.id);
      setReceivePaymentTotal(p.value);
      setReceivePaymentDesc(p.description);
      setReceivePaymentClientId(p.client_id);
      setReceivePaymentContractId(p.contract_id ?? null);
      setReceiveValue(String(p.value));
      setReceiveDate(p.due_date ? p.due_date.substring(0, 10) : format(new Date(), "yyyy-MM-dd"));
    }} disabled={payments.registerPayment.isPending}>
      <Check className="h-4 w-4 mr-1" />
      Receber
    </Button>
  )}
  ```

  **Arquivo:** `src/pages/FinancialPage.tsx`
  **Verificar:** `npm run build` sem erros de TypeScript.

  > **Nota:** `PinAuthDialog {...pinProps}` já está no JSX (linha ~2812). `Pencil` já está importado (linha ~53). Não há nada mais a adicionar.

---

## CORREÇÃO 2 — NFS-e mostrando invoices canceladas

### Achados de exploração

**O problema raiz:**
A query em `useInvoices` (`src/hooks/useInvoices.ts`, aprox. linha 85–110) **não filtra por status** quando chamada sem `filters.status` — ela retorna TODOS os registros da tabela `invoices` do período, incluindo `cancelada`, `cancelamento_pendente` e `cancelamento_erro`.

Na `FiscalPage.tsx`, `allInvoices` recebe o resultado direto:
```tsx
const { data: allInvoices = [], ... } = useInvoices(organizationId, dateFilters);
```

`dateFilters` só tem `competencia_from` / `competencia_to` — sem filtro de status. Logo, `allInvoices` contém canceladas, e elas aparecem nos `stats` (contadores dos cards) e no `pendingInvoices` (se a cancelada tiver `status="pendente"` por algum bug histórico).

**Abas que usam `allInvoices` diretamente:**
- `stats` (contadores nos 4 cards) — derivado de `allInvoices` na linha ~254–265.
- `noPdfInvoices` — `allInvoices.filter(i => i.status === "emitida" && !i.pdf_url)` — OK, não inclui canceladas.
- `pendingInvoices` — `allInvoices.filter(i => i.status === "pendente")` — OK, mas só porque filtra explicitamente. Porém canceladas com status `cancelamento_pendente` ou `cancelamento_erro` também podem aparecer nas stats.

**A aba Cancelamentos tem query PRÓPRIA e independente:**
`CancellationTab` (em `src/components/fiscal/CancellationTab.tsx`) faz sua própria query diretamente no Supabase, filtrando `.in("status", ["cancelamento_pendente", "cancelamento_erro", "cancelada"])`. Ela **não usa** `allInvoices` — está completamente isolada.

**InvoiceList** (abas Processando, Autorizadas, Rejeitadas) recebe `periodInterval` mas faz sua própria query interna (via `useInvoices` com `status` específico). Porém a aba Processando usa `allInvoices`? **Não** — usa o componente `<InvoiceList initialStatus="processando" ...>` que faz query própria.

**Conclusão:** o fix correto é **excluir da query principal** (em `useInvoices`) os status de cancelamento quando nenhum filtro de status é passado, **OU** filtrar localmente `allInvoices` em `FiscalPage` antes de usar em `stats` e outras derivações.

**Estratégia escolhida — filtro local em `FiscalPage.tsx`:**
Filtrar `allInvoices` localmente (após a query) criando uma derivação `activeInvoices` que exclui `cancelada`, `cancelamento_pendente` e `cancelamento_erro`. Usar `activeInvoices` nos `stats` e `pendingInvoices`. Manter `allInvoices` intocado para não impactar nada mais.

Razão da escolha: não alterar o hook `useInvoices` (que é usado em outros lugares, como `InvoiceEmitModal` e `InvoiceList`) para evitar efeitos colaterais. A mudança fica circunscrita a `FiscalPage.tsx`.

**Verificação sobre Casa Lumi e Woodin Machado:**
A ausência dessas notas na tela indica que elas existem no banco com status ativo (ex.: `pendente`, `processando` ou `emitida`) mas o filtro de competência `competencia_from`/`competencia_to` as excluía. Isso pode acontecer se:
- A nota foi criada sem `competencia` preenchido (campo nulo), e a query `gte("competencia", from)` com campo nulo retorna false no PostgreSQL.
- Após o fix do filtro local, as canceladas somem. As notas ativas devem aparecer normalmente se a competência estiver correta.
- Se ainda não aparecerem após o fix, será necessário verificar o campo `competencia` desses registros diretamente no Supabase.

---

### Plano de implementação — CORREÇÃO 2

- [ ] **3. Criar `activeInvoices` em `FiscalPage.tsx` excluindo os status de cancelamento.**

  Logo após a linha:
  ```tsx
  const { data: allInvoices = [], isLoading: loadingInvoices, refetch: refetchInvoices, sendInvoice, deleteInvoice, resetToPending, syncStatus } = useInvoices(organizationId, dateFilters);
  ```

  Adicionar (antes de qualquer `useMemo` que deriva de `allInvoices`):
  ```tsx
  // Exclui notas canceladas/em cancelamento do fluxo principal.
  // A CancellationTab tem query própria independente e não é afetada.
  const CANCEL_STATUSES = new Set(["cancelada", "cancelamento_pendente", "cancelamento_erro"]);
  const activeInvoices = useMemo(
    () => allInvoices.filter((i) => !CANCEL_STATUSES.has(i.status)),
    [allInvoices]
  );
  ```

  **Arquivo:** `src/pages/FiscalPage.tsx`
  **Verificar:** `npm run lint` sem erros.

- [ ] **4. Substituir `allInvoices` por `activeInvoices` nos `useMemo` de `stats` e `pendingInvoices`.**

  **4a. `stats`** — localizar o bloco (aprox. linha 254):
  ```tsx
  const stats = useMemo(() => {
    const pendentes   = allInvoices.filter((i) => i.status === "pendente");
    const processando = allInvoices.filter((i) => i.status === "processando" || i.status === "aguardando");
    const emitidas    = allInvoices.filter((i) => i.status === "emitida");
    const rejeitadas  = allInvoices.filter((i) => i.status === "rejeitada" && !!i.notaas_id);
    ...
  }, [allInvoices]);
  ```
  Substituir `allInvoices` por `activeInvoices` dentro e na dependência:
  ```tsx
  const stats = useMemo(() => {
    const pendentes   = activeInvoices.filter((i) => i.status === "pendente");
    const processando = activeInvoices.filter((i) => i.status === "processando" || i.status === "aguardando");
    const emitidas    = activeInvoices.filter((i) => i.status === "emitida");
    const rejeitadas  = activeInvoices.filter((i) => i.status === "rejeitada" && !!i.notaas_id);
    ...
  }, [activeInvoices]);
  ```

  **4b. `pendingInvoices`** — localizar (aprox. linha 255 após stats):
  ```tsx
  const pendingInvoices = useMemo(() =>
    allInvoices.filter((i) => i.status === "pendente"),
    [allInvoices]
  );
  ```
  Substituir por:
  ```tsx
  const pendingInvoices = useMemo(() =>
    activeInvoices.filter((i) => i.status === "pendente"),
    [activeInvoices]
  );
  ```

  **4c. `noPdfInvoices`** — localizar (aprox. linha 243):
  ```tsx
  const noPdfInvoices = useMemo(() =>
    allInvoices.filter((i) => i.status === "emitida" && !i.pdf_url),
    [allInvoices]
  );
  ```
  Substituir por:
  ```tsx
  const noPdfInvoices = useMemo(() =>
    activeInvoices.filter((i) => i.status === "emitida" && !i.pdf_url),
    [activeInvoices]
  );
  ```

  **Arquivo:** `src/pages/FiscalPage.tsx`
  **Verificar:** `npm run build` sem erros de TypeScript/compilação.

  > **Nota sobre o auto-disparo de PDFs (useEffect linha ~380):** esse `useEffect` itera `allInvoices` para disparar PDF de notas emitidas sem pdf_url. Como as canceladas têm `status !== "emitida"`, o filtro `.filter(i => i.status === "emitida" && !i.pdf_url)` já as exclui naturalmente. Não é necessário alterar.

---

## Verificação final

Após ambas as correções, executar:

```bash
npm run build
```

Resultado esperado: build completo sem erros. Se houver erros de TypeScript, corrigi-los antes de fechar.

```bash
npm run lint
```

Resultado esperado: sem novos erros (avisos existentes são aceitáveis).

---

## Resumo dos arquivos alterados

| Arquivo | Alteração |
|---|---|
| `src/pages/FinancialPage.tsx` | +import `useAuth`; +const `role`/`canAlterPaid`; substituição do botão Receber → lógica condicional Receber/Alterar com PIN |
| `src/pages/FiscalPage.tsx` | +const `activeInvoices` (useMemo); substituição de `allInvoices` → `activeInvoices` em `stats`, `pendingInvoices`, `noPdfInvoices` |

Nenhum outro arquivo precisa ser modificado.
