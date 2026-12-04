# Implementation Plan — Módulo Maestr.IA → Chatbot

> **Restrições obrigatórias** (reiterar para o coder):
> - NÃO alterar arquivos de migration SQL
> - NÃO alterar Edge Functions
> - NÃO renomear arquivos .tsx existentes (`BotConfigPage.tsx`, `MaestriaLayout.tsx`, etc.)
> - `MaestriaLayout.tsx` mantém o nome de arquivo — só muda o conteúdo visual
> - `src/pages/maestria/index.ts` mantém o nome de arquivo
> - Zero novos erros TypeScript (`npx tsc --noEmit`)
> - Trabalhar no branch `refactor/maestria-to-chatbot` antes de fazer push

---

## Achados da investigação (divergências vs. brief)

| Item | Brief dizia | Código real | Decisão |
|------|-------------|-------------|---------|
| Subtítulo atual de `MaestriaLayout.tsx` | "Configurações do agente de IA" | `"Configurações do Agente — canais da agência"` | Alterar para `"Configurações do bot e canais"` conforme brief |
| `AppSidebar.tsx` — toggle handler | — | Usa comparação de string `item.label === "Maestr.IA"` para decidir o estado de expansão | Ao trocar o label para `"Chatbot"`, atualizar **também** todas as ocorrências da string `"Maestr.IA"` no toggle handler e nas classes `cn(...)` do sidebar |
| `SettingsPage.tsx` — onde está `ChatAttendanceSection` | Aba "chatbot" ou "atendimento" | Está na aba `"integrations"`, sem aba dedicada — é apenas mais um `<SettingsSection>` dentro do `<TabsContent value="integrations">` | Remover somente o `<ChatAttendanceSection organizationId={organizationId} />` (e o import correspondente) de dentro do bloco `<TabsContent value="integrations">`. Não há aba nem tab a deletar. |
| `validTabs` em `SettingsPage.tsx` | — | `new Set(["permissions","integrations","fiscal","recruitment","general","contracts","products","email-templates","propostas-template"])` — não há "chatbot" nem "atendimento" | Nenhuma alteração nos validTabs necessária |
| `ChatAttendanceSection` no barrel `settings/index.ts` | — | Está exportada — `export { ChatAttendanceSection } from "./ChatAttendanceSection"` | Manter a exportação no index (componente não é deletado) |
| Import no `SettingsPage.tsx` | — | Importa `ChatAttendanceSection` do barrel `@/components/settings` junto com outros | Remover `ChatAttendanceSection` da desestruturação do import. Verificar se o barrel restante ainda é usado (sim, outros são usados). |
| `useOrganization()` | Retorna `organizationId` | Retorna `profile?.organization_id \| undefined` — uso direto, sem wrapper | `ChatbotAtendimentoPage` usa `const organizationId = useOrganization()` direto |
| `useMetaConnections().create` | Campo `connection_method: 'manual'` | Assinatura confirma `connection_method?: ConnectionEnvironment` — não, é `ConnectionMethod` (`"oauth" \| "manual" \| "embedded_signup"`) | Correto, passar `connection_method: "manual"` |
| Ícones `Wifi` e `Headphones` | Devem estar disponíveis | `Wifi` é usado em `PinAuthDialog.tsx`. `Headphones` é usado em `c:\automacoes\Site` mas **não** no CRM. Ambos existem em `lucide-react` (mesma dep do projeto). | Importar normalmente de `lucide-react` — estão disponíveis |
| `AppSidebar` — collapible state | — | O estado de expansão usa ternário encadeado: `item.label === "Comercial" ? ... : item.label === "Maestr.IA" ? maestriaExpanded : conteudoExpanded`. Ao mudar label para `"Chatbot"`, o ternário deve usar `"Chatbot"` | Atualizar todas as 3 ocorrências do ternário no sidebar |

---

## Passos de implementação

### Passo 0 — Criar branch de trabalho

```bash
cd c:\automacoes\CRM
git checkout -b refactor/maestria-to-chatbot
```

Verificar: `git branch` mostra `* refactor/maestria-to-chatbot`.

---

### Passo 1 — `src/components/layout/AppSidebar.tsx`

**Alterações necessárias:**

**1a) Adicionar `Wifi` e `Headphones` aos imports de lucide-react** (linha ~28):

```tsx
// Antes (trecho dos imports existentes):
import {
  ...
  Bot,
  BookOpen,
  GitBranch,
  Zap,
  Settings2,
  MessageSquare,
} from "lucide-react";

// Depois — acrescentar Wifi e Headphones:
import {
  ...
  Bot,
  BookOpen,
  GitBranch,
  Zap,
  Settings2,
  MessageSquare,
  Wifi,
  Headphones,
} from "lucide-react";
```

**1b) Alterar o grupo collapsible de "Maestr.IA" para "Chatbot"** (objeto no array `navItems`, por volta da linha 81):

```tsx
// Antes:
{
  type: "collapsible",
  label: "Maestr.IA",
  icon: Bot,
  children: [
    { title: "Config. do Bot",       url: "/maestria/bot",          icon: Settings2,     module: "maestria" },
    { title: "Base de Conhecimento", url: "/maestria/knowledge",    icon: BookOpen,      module: "maestria" },
    { title: "Flow Builder",         url: "/maestria/flow",         icon: GitBranch,     module: "maestria" },
    { title: "Templates WhatsApp",   url: "/maestria/templates",    icon: MessageSquare, module: "maestria" },
    { title: "Respostas Rápidas",    url: "/maestria/quick-replies", icon: Zap,          module: "maestria" },
  ],
},

// Depois:
{
  type: "collapsible",
  label: "Chatbot",
  icon: Bot,
  children: [
    { title: "Canais",               url: "/chatbot/canais",        icon: Wifi,          module: "maestria" },
    { title: "Atendimento",          url: "/chatbot/atendimento",   icon: Headphones,    module: "maestria" },
    { title: "Config. do Bot",       url: "/chatbot/bot",           icon: Settings2,     module: "maestria" },
    { title: "Base de Conhecimento", url: "/chatbot/knowledge",     icon: BookOpen,      module: "maestria" },
    { title: "Flow Builder",         url: "/chatbot/flow",          icon: GitBranch,     module: "maestria" },
    { title: "Templates WhatsApp",   url: "/chatbot/templates",     icon: MessageSquare, module: "maestria" },
    { title: "Respostas Rápidas",    url: "/chatbot/quick-replies", icon: Zap,           module: "maestria" },
  ],
},
```

> Nota: `module: "maestria"` permanece igual — é a chave de permissão, não o label.

**1c) Atualizar as 3 referências a `"Maestr.IA"` no corpo do componente `AppSidebar`** (buscar por `"Maestr.IA"` no arquivo, há exatamente 3 ocorrências no corpo do componente — toggle onClick, ChevronDown className, e div de container className):

Linha ~202 — onClick do botão collapsible:
```tsx
// Antes:
onClick={() => item.label === "Comercial" ? setComercialExpanded(!comercialExpanded) : item.label === "Maestr.IA" ? setMaestriaExpanded(!maestriaExpanded) : setConteudoExpanded(!conteudoExpanded)}

// Depois:
onClick={() => item.label === "Comercial" ? setComercialExpanded(!comercialExpanded) : item.label === "Chatbot" ? setMaestriaExpanded(!maestriaExpanded) : setConteudoExpanded(!conteudoExpanded)}
```

Linha ~217 — ChevronDown className:
```tsx
// Antes:
className={cn("...", (item.label === "Comercial" ? comercialExpanded : item.label === "Maestr.IA" ? maestriaExpanded : conteudoExpanded) && "rotate-180")}

// Depois:
className={cn("...", (item.label === "Comercial" ? comercialExpanded : item.label === "Chatbot" ? maestriaExpanded : conteudoExpanded) && "rotate-180")}
```

Linha ~225 — div overflow className:
```tsx
// Antes:
!collapsed && (item.label === "Comercial" ? comercialExpanded : item.label === "Maestr.IA" ? maestriaExpanded : conteudoExpanded) ? "max-h-96 opacity-100 mt-1.5" : "max-h-0 opacity-0 mt-0"

// Depois:
!collapsed && (item.label === "Comercial" ? comercialExpanded : item.label === "Chatbot" ? maestriaExpanded : conteudoExpanded) ? "max-h-96 opacity-100 mt-1.5" : "max-h-0 opacity-0 mt-0"
```

> Nota: a variável de estado `maestriaExpanded` / `setMaestriaExpanded` **mantém o nome** — só o string comparado muda.

**Verificar:** `npx tsc --noEmit` sem erros novos.

---

### Passo 2 — `src/App.tsx`

**2a) Adicionar lazy imports para as duas novas páginas** (após o bloco `// ── Módulo Maestr.IA ──`):

```tsx
// Acrescentar após os imports existentes do módulo Maestr.IA:
const ChatbotCanaisPage    = lazy(() => import("./pages/maestria/ChatbotCanaisPage").then(m => ({ default: m.ChatbotCanaisPage })));
const ChatbotAtendimentoPage = lazy(() => import("./pages/maestria/ChatbotAtendimentoPage").then(m => ({ default: m.ChatbotAtendimentoPage })));
```

**2b) Substituir o bloco de rotas `/maestria` por `/chatbot`** (linhas ~257-265):

```tsx
// Antes:
{/* ── Módulo Maestr.IA ── */}
<Route path="/maestria" element={<Suspense fallback={<PageLoader />}><MaestriaLayout /></Suspense>}>
  <Route index element={<Navigate to="/maestria/bot" replace />} />
  <Route path="bot"          element={<Suspense fallback={<PageLoader />}><BotConfigPage /></Suspense>} />
  <Route path="knowledge"    element={<Suspense fallback={<PageLoader />}><KnowledgeBasePage /></Suspense>} />
  <Route path="flow"         element={<Suspense fallback={<PageLoader />}><FlowBuilderPage /></Suspense>} />
  <Route path="templates"    element={<Suspense fallback={<PageLoader />}><WhatsAppTemplatesPage /></Suspense>} />
  <Route path="quick-replies" element={<Suspense fallback={<PageLoader />}><QuickRepliesPage /></Suspense>} />
</Route>

// Depois:
{/* ── Módulo Chatbot (ex Maestr.IA) — redirects de /maestria para /chatbot ── */}
<Route path="/maestria" element={<Navigate to="/chatbot" replace />} />
<Route path="/maestria/bot"          element={<Navigate to="/chatbot/bot" replace />} />
<Route path="/maestria/knowledge"    element={<Navigate to="/chatbot/knowledge" replace />} />
<Route path="/maestria/flow"         element={<Navigate to="/chatbot/flow" replace />} />
<Route path="/maestria/templates"    element={<Navigate to="/chatbot/templates" replace />} />
<Route path="/maestria/quick-replies" element={<Navigate to="/chatbot/quick-replies" replace />} />
<Route path="/chatbot" element={<Suspense fallback={<PageLoader />}><MaestriaLayout /></Suspense>}>
  <Route index element={<Navigate to="/chatbot/canais" replace />} />
  <Route path="canais"       element={<Suspense fallback={<PageLoader />}><ChatbotCanaisPage /></Suspense>} />
  <Route path="atendimento"  element={<Suspense fallback={<PageLoader />}><ChatbotAtendimentoPage /></Suspense>} />
  <Route path="bot"          element={<Suspense fallback={<PageLoader />}><BotConfigPage /></Suspense>} />
  <Route path="knowledge"    element={<Suspense fallback={<PageLoader />}><KnowledgeBasePage /></Suspense>} />
  <Route path="flow"         element={<Suspense fallback={<PageLoader />}><FlowBuilderPage /></Suspense>} />
  <Route path="templates"    element={<Suspense fallback={<PageLoader />}><WhatsAppTemplatesPage /></Suspense>} />
  <Route path="quick-replies" element={<Suspense fallback={<PageLoader />}><QuickRepliesPage /></Suspense>} />
</Route>
```

> Notas:
> - Os redirects `/maestria/*` ficam **fora** do `<Route path="/chatbot">` (são rotas irmãs), dentro do `<Route element={<ModuleGuard />}>`.
> - O index agora redireciona para `/chatbot/canais` (nova primeira aba).
> - Os lazy imports `MaestriaLayout`, `BotConfigPage`, etc. **não mudam** — apenas os paths de rota mudam.

**Verificar:** `npx tsc --noEmit` sem erros novos.

---

### Passo 3 — `src/pages/maestria/MaestriaLayout.tsx`

**3a) Atualizar imports** — adicionar `Wifi` e `Headphones` e remover os que não são mais usados se necessário:

```tsx
// Antes:
import { Bot, BookOpen, GitBranch, MessageSquare, Zap, ShieldOff } from "lucide-react";

// Depois:
import { Bot, BookOpen, GitBranch, MessageSquare, Zap, ShieldOff, Wifi, Headphones } from "lucide-react";
```

**3b) Atualizar `NAV_ITEMS`** — trocar todas as URLs `/maestria/*` por `/chatbot/*` e adicionar os dois novos itens como primeiros:

```tsx
// Antes:
const NAV_ITEMS = [
  { to: "/maestria/bot",           label: "Config. do Bot",        icon: Bot },
  { to: "/maestria/knowledge",     label: "Base de Conhecimento",  icon: BookOpen },
  { to: "/maestria/flow",          label: "Flow Builder",          icon: GitBranch },
  { to: "/maestria/templates",     label: "Templates WhatsApp",    icon: MessageSquare },
  { to: "/maestria/quick-replies", label: "Respostas Rápidas",     icon: Zap },
];

// Depois:
const NAV_ITEMS = [
  { to: "/chatbot/canais",        label: "Canais",                icon: Wifi },
  { to: "/chatbot/atendimento",   label: "Atendimento",           icon: Headphones },
  { to: "/chatbot/bot",           label: "Config. do Bot",        icon: Bot },
  { to: "/chatbot/knowledge",     label: "Base de Conhecimento",  icon: BookOpen },
  { to: "/chatbot/flow",          label: "Flow Builder",          icon: GitBranch },
  { to: "/chatbot/templates",     label: "Templates WhatsApp",    icon: MessageSquare },
  { to: "/chatbot/quick-replies", label: "Respostas Rápidas",     icon: Zap },
];
```

**3c) Atualizar o cabeçalho** no JSX retornado:

```tsx
// Antes:
<h1 className="font-display text-2xl font-bold text-foreground flex items-center gap-2">
  <Bot className="h-6 w-6 text-primary" />
  Maestr.IA
</h1>
<p className="text-sm text-muted-foreground mt-0.5">
  Configurações do Agente — canais da agência
</p>

// Depois:
<h1 className="font-display text-2xl font-bold text-foreground flex items-center gap-2">
  <Bot className="h-6 w-6 text-primary" />
  Chatbot
</h1>
<p className="text-sm text-muted-foreground mt-0.5">
  Configurações do bot e canais
</p>
```

**3d) Atualizar a mensagem de acesso negado** (opcional, mas consistente):

```tsx
// Antes:
configurações do Maestr.IA.

// Depois:
configurações do Chatbot.
```

**Verificar:** `npx tsc --noEmit` sem erros novos.

---

### Passo 4 — `src/pages/maestria/ChatbotCanaisPage.tsx` (CRIAR — arquivo novo)

Criar o arquivo `src/pages/maestria/ChatbotCanaisPage.tsx` com o conteúdo abaixo.

**Estrutura completa:**

```tsx
/**
 * ChatbotCanaisPage
 *
 * Gerencia contas Meta da agência (client_id IS NULL) via conexão manual.
 * Sem OAuth — apenas criação manual de conexões.
 */

import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { useOrganization } from "@/hooks/useOrganization";
import { useMetaConnections, type MetaProvider } from "@/hooks/useMetaConnections";
import {
  Card, CardContent, CardHeader, CardTitle, CardDescription,
} from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter, DialogDescription,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from "@/components/ui/select";
import { toast } from "sonner";
import { Plus, Settings, Trash2, Wifi } from "lucide-react";

// ── Helpers ────────────────────────────────────────────────────────────────────

const PROVIDER_LABELS: Record<MetaProvider, string> = {
  whatsapp:   "WhatsApp",
  instagram:  "Instagram",
  facebook:   "Facebook",
  meta_multi: "Meta Multi",
};

const STATUS_VARIANT: Record<string, "default" | "secondary" | "destructive" | "outline"> = {
  active:   "default",
  inactive: "secondary",
  expired:  "destructive",
  error:    "destructive",
  revoked:  "destructive",
  needs_reauthentication: "destructive",
};

// ── Form state ─────────────────────────────────────────────────────────────────

interface FormState {
  provider: MetaProvider;
  display_name: string;
  use_agency_token: boolean;
  access_token: string;
  // WhatsApp
  waba_id: string;
  whatsapp_phone_number_id: string;
  whatsapp_display_phone_number: string;
  // Instagram
  instagram_account_id: string;
  instagram_username: string;
  // Facebook
  facebook_page_id: string;
  facebook_page_name: string;
}

const EMPTY_FORM: FormState = {
  provider: "whatsapp",
  display_name: "",
  use_agency_token: true,
  access_token: "",
  waba_id: "",
  whatsapp_phone_number_id: "",
  whatsapp_display_phone_number: "",
  instagram_account_id: "",
  instagram_username: "",
  facebook_page_id: "",
  facebook_page_name: "",
};

// ── Componente ─────────────────────────────────────────────────────────────────

export function ChatbotCanaisPage() {
  const navigate = useNavigate();
  const orgId = useOrganization();
  const { connections, isLoading, create, disconnect } = useMetaConnections();
  const [dialogOpen, setDialogOpen] = useState(false);
  const [form, setForm] = useState<FormState>(EMPTY_FORM);
  const [saving, setSaving] = useState(false);

  // Filtrar: apenas conexões da agência (client_id IS NULL), excluindo desconectadas
  const agencyConnections = connections.filter(c => c.client_id === null);

  const setField = <K extends keyof FormState>(key: K, value: FormState[K]) =>
    setForm(prev => ({ ...prev, [key]: value }));

  const handleCreate = async () => {
    if (!orgId) return;
    if (!form.display_name.trim()) {
      toast.error("Informe um nome para a conexão.");
      return;
    }
    if (!form.use_agency_token && !form.access_token.trim()) {
      toast.error("Informe o Access Token ou marque 'Usar token da agência'.");
      return;
    }

    setSaving(true);
    try {
      const payload: Parameters<typeof create.mutateAsync>[0] = {
        provider: form.provider,
        connection_method: "manual" as const,
        display_name: form.display_name.trim() || undefined,
        use_agency_token: form.use_agency_token,
        access_token: form.use_agency_token ? undefined : form.access_token.trim() || undefined,
        // campos por provider
        ...(form.provider === "whatsapp" && {
          waba_id: form.waba_id.trim() || undefined,
          whatsapp_phone_number_id: form.whatsapp_phone_number_id.trim() || undefined,
          whatsapp_display_phone_number: form.whatsapp_display_phone_number.trim() || undefined,
        }),
        ...(form.provider === "instagram" && {
          instagram_account_id: form.instagram_account_id.trim() || undefined,
          instagram_username: form.instagram_username.trim() || undefined,
        }),
        ...(form.provider === "facebook" && {
          facebook_page_id: form.facebook_page_id.trim() || undefined,
          facebook_page_name: form.facebook_page_name.trim() || undefined,
        }),
      };

      await create.mutateAsync(payload);
      toast.success("Conexão criada com sucesso!");
      setDialogOpen(false);
      setForm(EMPTY_FORM);
    } catch (err: unknown) {
      toast.error(`Erro: ${(err as Error).message}`);
    } finally {
      setSaving(false);
    }
  };

  const handleRemove = async (connectionId: string) => {
    if (!confirm("Remover esta conexão?")) return;
    try {
      await disconnect.mutateAsync({ connection_id: connectionId, mode: "deactivate" });
      toast.success("Conexão removida.");
    } catch (err: unknown) {
      toast.error(`Erro: ${(err as Error).message}`);
    }
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex items-center justify-between">
        <div>
          <h2 className="text-lg font-semibold flex items-center gap-2">
            <Wifi className="h-5 w-5 text-primary" />
            Canais
          </h2>
          <p className="text-sm text-muted-foreground mt-0.5">
            Gerencie as contas Meta (WhatsApp, Instagram, Facebook) da agência.
          </p>
        </div>
        <Button onClick={() => { setForm(EMPTY_FORM); setDialogOpen(true); }} size="sm">
          <Plus className="h-4 w-4 mr-1.5" />
          Adicionar conta
        </Button>
      </div>

      {/* Lista de conexões */}
      {isLoading ? (
        <p className="text-sm text-muted-foreground">Carregando...</p>
      ) : agencyConnections.length === 0 ? (
        <Card>
          <CardContent className="py-12 text-center">
            <Wifi className="h-10 w-10 text-muted-foreground/40 mx-auto mb-3" />
            <p className="text-sm text-muted-foreground">
              Nenhuma conta Meta configurada para a agência.
            </p>
            <Button
              variant="outline"
              size="sm"
              className="mt-4"
              onClick={() => { setForm(EMPTY_FORM); setDialogOpen(true); }}
            >
              <Plus className="h-4 w-4 mr-1.5" /> Adicionar primeira conta
            </Button>
          </CardContent>
        </Card>
      ) : (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {agencyConnections.map(conn => (
            <Card key={conn.id} className="relative">
              <CardHeader className="pb-2">
                <div className="flex items-start justify-between gap-2">
                  <CardTitle className="text-sm font-semibold truncate">
                    {conn.display_name ?? conn.id.slice(0, 8)}
                  </CardTitle>
                  <Badge variant={STATUS_VARIANT[conn.status] ?? "outline"} className="shrink-0 text-[10px]">
                    {conn.status}
                  </Badge>
                </div>
                <CardDescription className="text-xs">
                  {PROVIDER_LABELS[conn.provider] ?? conn.provider}
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-1.5 text-xs text-muted-foreground">
                {conn.waba_id && <p>WABA: {conn.waba_id}</p>}
                {conn.whatsapp_phone_number_id && <p>Phone ID: {conn.whatsapp_phone_number_id}</p>}
                {conn.whatsapp_display_phone_number && <p>{conn.whatsapp_display_phone_number}</p>}
                {conn.instagram_account_id && <p>IG ID: {conn.instagram_account_id}</p>}
                {conn.instagram_username && <p>@{conn.instagram_username}</p>}
                {conn.facebook_page_id && <p>Page ID: {conn.facebook_page_id}</p>}
                {conn.facebook_page_name && <p>{conn.facebook_page_name}</p>}

                <div className="flex gap-2 pt-2">
                  <Button
                    variant="outline"
                    size="sm"
                    className="flex-1 text-xs"
                    onClick={() => navigate(`/chatbot/bot?conn=${conn.id}`)}
                  >
                    <Settings className="h-3.5 w-3.5 mr-1" />
                    Configurar Bot
                  </Button>
                  <Button
                    variant="outline"
                    size="sm"
                    className="text-destructive hover:bg-destructive/10"
                    onClick={() => handleRemove(conn.id)}
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </Button>
                </div>
              </CardContent>
            </Card>
          ))}
        </div>
      )}

      {/* Dialog — Criar conexão manual */}
      <Dialog open={dialogOpen} onOpenChange={setDialogOpen}>
        <DialogContent className="max-w-md max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>Adicionar conta Meta</DialogTitle>
            <DialogDescription>
              Configure uma conta manualmente sem OAuth.
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-4 py-2">
            {/* Provider */}
            <div className="space-y-1.5">
              <Label>Canal</Label>
              <Select
                value={form.provider}
                onValueChange={v => setField("provider", v as MetaProvider)}
              >
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="whatsapp">WhatsApp</SelectItem>
                  <SelectItem value="instagram">Instagram</SelectItem>
                  <SelectItem value="facebook">Facebook</SelectItem>
                </SelectContent>
              </Select>
            </div>

            {/* Nome */}
            <div className="space-y-1.5">
              <Label>Nome da conexão</Label>
              <Input
                value={form.display_name}
                onChange={e => setField("display_name", e.target.value)}
                placeholder="ex: WhatsApp Agência Principal"
              />
            </div>

            {/* Campos condicionais por provider */}
            {form.provider === "whatsapp" && (
              <>
                <div className="space-y-1.5">
                  <Label>WABA ID</Label>
                  <Input
                    value={form.waba_id}
                    onChange={e => setField("waba_id", e.target.value)}
                    placeholder="ID da conta WhatsApp Business"
                  />
                </div>
                <div className="space-y-1.5">
                  <Label>Phone Number ID</Label>
                  <Input
                    value={form.whatsapp_phone_number_id}
                    onChange={e => setField("whatsapp_phone_number_id", e.target.value)}
                    placeholder="ID do número no WABA"
                  />
                </div>
                <div className="space-y-1.5">
                  <Label>Número de exibição</Label>
                  <Input
                    value={form.whatsapp_display_phone_number}
                    onChange={e => setField("whatsapp_display_phone_number", e.target.value)}
                    placeholder="+55 11 99999-9999"
                  />
                </div>
              </>
            )}

            {form.provider === "instagram" && (
              <>
                <div className="space-y-1.5">
                  <Label>Instagram Account ID</Label>
                  <Input
                    value={form.instagram_account_id}
                    onChange={e => setField("instagram_account_id", e.target.value)}
                    placeholder="ID da conta Instagram Business"
                  />
                </div>
                <div className="space-y-1.5">
                  <Label>Username</Label>
                  <Input
                    value={form.instagram_username}
                    onChange={e => setField("instagram_username", e.target.value)}
                    placeholder="@usuario"
                  />
                </div>
              </>
            )}

            {form.provider === "facebook" && (
              <>
                <div className="space-y-1.5">
                  <Label>Page ID</Label>
                  <Input
                    value={form.facebook_page_id}
                    onChange={e => setField("facebook_page_id", e.target.value)}
                    placeholder="ID da Página do Facebook"
                  />
                </div>
                <div className="space-y-1.5">
                  <Label>Nome da página</Label>
                  <Input
                    value={form.facebook_page_name}
                    onChange={e => setField("facebook_page_name", e.target.value)}
                    placeholder="Nome da página"
                  />
                </div>
              </>
            )}

            {/* Token da agência */}
            <div className="flex items-center justify-between rounded-lg border p-3">
              <div>
                <Label htmlFor="use-agency-token" className="cursor-pointer">
                  Usar token da agência
                </Label>
                <p className="text-xs text-muted-foreground mt-0.5">
                  Usa o token global configurado em Configurações → Integrações.
                </p>
              </div>
              <Switch
                id="use-agency-token"
                checked={form.use_agency_token}
                onCheckedChange={v => setField("use_agency_token", v)}
              />
            </div>

            {/* Access Token (só se não usar token da agência) */}
            {!form.use_agency_token && (
              <div className="space-y-1.5">
                <Label>Access Token</Label>
                <Input
                  type="password"
                  value={form.access_token}
                  onChange={e => setField("access_token", e.target.value)}
                  placeholder="Token de acesso Meta"
                />
              </div>
            )}
          </div>

          <DialogFooter>
            <Button variant="outline" onClick={() => setDialogOpen(false)} disabled={saving}>
              Cancelar
            </Button>
            <Button onClick={handleCreate} disabled={saving}>
              {saving ? "Salvando..." : "Salvar"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
```

**Passo adicional:** Exportar a nova página no barrel `src/pages/maestria/index.ts`:

```ts
// Acrescentar no final de src/pages/maestria/index.ts:
export { ChatbotCanaisPage } from './ChatbotCanaisPage';
export { ChatbotAtendimentoPage } from './ChatbotAtendimentoPage';
```

**Verificar:** `npx tsc --noEmit` sem erros novos.

---

### Passo 5 — `src/pages/maestria/ChatbotAtendimentoPage.tsx` (CRIAR — arquivo novo)

Criar o arquivo `src/pages/maestria/ChatbotAtendimentoPage.tsx`:

```tsx
/**
 * ChatbotAtendimentoPage
 *
 * Página dedicada para configurações de Atendimento & Chatbot.
 * Wrapper de ChatAttendanceSection movida das Configurações → Chatbot.
 */

import { useOrganization } from "@/hooks/useOrganization";
import { ChatAttendanceSection } from "@/components/settings/ChatAttendanceSection";
import { Headphones } from "lucide-react";

export function ChatbotAtendimentoPage() {
  const organizationId = useOrganization();

  return (
    <div className="space-y-6">
      {/* Header */}
      <div>
        <h2 className="text-lg font-semibold flex items-center gap-2">
          <Headphones className="h-5 w-5 text-primary" />
          Atendimento
        </h2>
        <p className="text-sm text-muted-foreground mt-0.5">
          Configure horários, filas e transferência para humanos.
        </p>
      </div>

      <ChatAttendanceSection organizationId={organizationId} />
    </div>
  );
}
```

> Nota: `ChatAttendanceSection` aceita `organizationId?: string` — o tipo `string | undefined` retornado por `useOrganization()` é compatível.

**Verificar:** `npx tsc --noEmit` sem erros novos.

---

### Passo 6 — `src/pages/SettingsPage.tsx`

**6a) Remover `ChatAttendanceSection` da desestruturação do import** (linha ~3):

```tsx
// Antes:
import {
  ApiKeysSection,
  ChatAttendanceSection,
  SettingsInput,
  SettingsSection,
  WebhooksSection,
  N8nSection,
  GoogleCalendarSection,
  ResendSection,
  PermissionsSection,
  HolidaysSection,
  C8ControlSection,
  EmailTemplatesTab,
} from "@/components/settings";

// Depois (remover ChatAttendanceSection):
import {
  ApiKeysSection,
  SettingsInput,
  SettingsSection,
  WebhooksSection,
  N8nSection,
  GoogleCalendarSection,
  ResendSection,
  PermissionsSection,
  HolidaysSection,
  C8ControlSection,
  EmailTemplatesTab,
} from "@/components/settings";
```

**6b) Remover o JSX `<ChatAttendanceSection organizationId={organizationId} />`** dentro do `<TabsContent value="integrations">` (linha ~395):

```tsx
// Antes (trecho dentro de TabsContent value="integrations"):
          <WebhooksSection />
          <N8nSection />
          <ChatAttendanceSection organizationId={organizationId} />
          <AgencyMetaTokenSection />

// Depois:
          <WebhooksSection />
          <N8nSection />
          <AgencyMetaTokenSection />
```

> Não deletar o componente `ChatAttendanceSection.tsx` — apenas remover o uso em `SettingsPage.tsx`.  
> Não há aba "chatbot" ou "atendimento" para remover dos `validTabs` — a seção era inline na aba "integrations".

**Verificar:** `npx tsc --noEmit` sem erros novos.

---

### Passo 7 — Verificação TypeScript completa

Rodar o check completo:

```bash
cd c:\automacoes\CRM
npx tsc --noEmit
```

Esperado: zero erros novos. Qualquer erro de "Cannot find module" nas novas páginas indica que o export no `index.ts` não foi adicionado — corrigir antes de prosseguir.

---

### Passo 8 — Commit e push

```bash
cd c:\automacoes\CRM
git add src/components/layout/AppSidebar.tsx
git add src/App.tsx
git add src/pages/maestria/MaestriaLayout.tsx
git add src/pages/maestria/ChatbotCanaisPage.tsx
git add src/pages/maestria/ChatbotAtendimentoPage.tsx
git add src/pages/maestria/index.ts
git add src/pages/SettingsPage.tsx
git commit -m "refactor: renomear módulo Maestr.IA → Chatbot com novas abas Canais e Atendimento"
git push -u origin refactor/maestria-to-chatbot
```

---

## Resumo de arquivos alterados/criados

| Ação | Arquivo |
|------|---------|
| Alterar | `src/components/layout/AppSidebar.tsx` |
| Alterar | `src/App.tsx` |
| Alterar | `src/pages/maestria/MaestriaLayout.tsx` |
| Alterar | `src/pages/maestria/index.ts` |
| Alterar | `src/pages/SettingsPage.tsx` |
| **Criar** | `src/pages/maestria/ChatbotCanaisPage.tsx` |
| **Criar** | `src/pages/maestria/ChatbotAtendimentoPage.tsx` |
| Não tocar | `src/components/settings/ChatAttendanceSection.tsx` |
| Não tocar | Qualquer arquivo de migration SQL |
| Não tocar | Qualquer Edge Function |

---

## Pontos de atenção para o coder

1. **`AppSidebar.tsx` tem 3 comparações de string com `"Maestr.IA"`** no corpo do componente (não só no array de dados). Todas precisam ser trocadas para `"Chatbot"`. Buscar por `"Maestr.IA"` no arquivo e trocar todas as 3 ocorrências dentro das funções/JSX (o array `navItems` é a quarta e mais óbvia).

2. **O index route de `/chatbot` muda para `/chatbot/canais`** (antes era `/maestria/bot`). O coder deve confirmar que `<Route index element={<Navigate to="/chatbot/canais" replace />} />` está dentro de `<Route path="/chatbot" ...>`.

3. **Os redirects `/maestria/*` devem ser rotas irmãs** de `/chatbot` dentro do `<Route element={<ModuleGuard />}>`, não dentro de `<Route path="/chatbot">`.

4. **`ChatbotCanaisPage` — query de conexões**: o hook `useMetaConnections()` já filtra por `organization_id` e exclui `status in (disconnected, revoked)`. O filtro adicional `client_id === null` é feito no cliente com `.filter(c => c.client_id === null)` — não na query. Isso é suficiente para este caso pois a agência tem poucas conexões.

5. **`connection_method: "manual" as const`** — o TypeScript pode inferir o tipo do campo como `string` sem o `as const`. Usar o type cast explícito ou importar `ConnectionMethod` do hook para tipar o payload corretamente.
