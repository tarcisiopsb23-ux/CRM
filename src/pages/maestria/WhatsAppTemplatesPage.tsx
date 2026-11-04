/**
 * WhatsAppTemplatesPage
 *
 * Lista e cria templates WhatsApp Business por conexão Meta.
 * Usa useWhatsAppTemplates para todas as operações de template.
 */

import { useState } from "react";
import { useOutletContext } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/lib/supabase";
import { useOrganization } from "@/hooks/useOrganization";
import {
  useWhatsAppTemplates,
  type CreateTemplateInput,
  type TemplateCategory,
  type TemplateComponent,
} from "@/hooks/useWhatsAppTemplates";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Card, CardContent } from "@/components/ui/card";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { RefreshCw, Plus, Trash2, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { cn } from "@/lib/utils";
import type { MaestriaOutletContext } from "./MaestriaLayout";

// ── Types ─────────────────────────────────────────────────────────────────────

interface MetaConnection {
  id: string;
  waba_id: string;
  label?: string | null;
  description?: string | null;
}

// ── Category options ──────────────────────────────────────────────────────────

const CATEGORY_OPTIONS: { value: TemplateCategory; label: string }[] = [
  { value: "UTILITY",        label: "Utilidade" },
  { value: "MARKETING",      label: "Marketing" },
  { value: "AUTHENTICATION", label: "Autenticação" },
];

const HEADER_TYPE_OPTIONS = [
  { value: "none",     label: "Sem cabeçalho" },
  { value: "TEXT",     label: "Texto" },
  { value: "IMAGE",    label: "Imagem" },
  { value: "VIDEO",    label: "Vídeo" },
  { value: "DOCUMENT", label: "Documento" },
];

// ── Create template form state ─────────────────────────────────────────────────

interface FormState {
  name: string;
  category: TemplateCategory;
  language: string;
  headerType: string;
  headerContent: string;
  body: string;
  footer: string;
  variableMapping: Array<{ key: string; value: string }>;
}

const DEFAULT_FORM: FormState = {
  name: "",
  category: "UTILITY",
  language: "pt_BR",
  headerType: "none",
  headerContent: "",
  body: "",
  footer: "",
  variableMapping: [],
};

// ── Page ──────────────────────────────────────────────────────────────────────

export function WhatsAppTemplatesPage() {
  // We consume the context even though we use org-level templates (not per-client)
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  const _ctx = useOutletContext<MaestriaOutletContext>();
  const organizationId = useOrganization();

  const [selectedConnectionId, setSelectedConnectionId] = useState<string>("");
  const [createOpen, setCreateOpen] = useState(false);
  const [form, setForm] = useState<FormState>(DEFAULT_FORM);

  // ── Fetch connections ──────────────────────────────────────────────────────
  const connectionsQuery = useQuery<MetaConnection[]>({
    queryKey: ["meta_connections", organizationId],
    queryFn: async () => {
      if (!organizationId) return [];
      const { data, error } = await supabase
        .from("meta_connections" as any)
        .select("id, waba_id, label, description")
        .eq("organization_id", organizationId)
        .order("created_at");
      if (error) {
        // Table may not exist yet — fail silently
        console.warn("[WhatsAppTemplatesPage] meta_connections:", error.message);
        return [];
      }
      return (data ?? []) as MetaConnection[];
    },
    enabled: !!organizationId,
    staleTime: 60_000,
  });

  const connections = connectionsQuery.data ?? [];
  const connectionId = selectedConnectionId || connections[0]?.id || "";

  // ── Templates hook ─────────────────────────────────────────────────────────
  const { templates, isLoading, statusLabel, statusColor, listFromMeta, create, remove } =
    useWhatsAppTemplates(connectionId);

  // ── Form helpers ───────────────────────────────────────────────────────────
  function setField<K extends keyof FormState>(key: K, value: FormState[K]) {
    setForm((prev) => ({ ...prev, [key]: value }));
  }

  function addMappingRow() {
    setField("variableMapping", [...form.variableMapping, { key: "", value: "" }]);
  }

  function removeMappingRow(index: number) {
    setField(
      "variableMapping",
      form.variableMapping.filter((_, i) => i !== index)
    );
  }

  function updateMappingRow(index: number, field: "key" | "value", val: string) {
    setField(
      "variableMapping",
      form.variableMapping.map((r, i) => (i === index ? { ...r, [field]: val } : r))
    );
  }

  // ── Build components array from form ──────────────────────────────────────
  function buildComponents(): TemplateComponent[] {
    const comps: TemplateComponent[] = [];

    if (form.headerType !== "none" && form.headerContent.trim()) {
      comps.push({
        type: "HEADER",
        format: form.headerType as TemplateComponent["format"],
        text: form.headerType === "TEXT" ? form.headerContent : undefined,
      });
    }

    if (form.body.trim()) {
      comps.push({ type: "BODY", text: form.body.trim() });
    }

    if (form.footer.trim()) {
      comps.push({ type: "FOOTER", text: form.footer.trim() });
    }

    return comps;
  }

  async function handleCreate() {
    if (!form.name.trim() || !form.body.trim()) {
      toast.error("Nome e corpo da mensagem são obrigatórios.");
      return;
    }
    if (!connectionId) {
      toast.error("Selecione uma conexão Meta.");
      return;
    }

    const mapping: Record<string, string> = {};
    const examples: Record<string, string> = {};
    for (const row of form.variableMapping) {
      if (row.key.trim()) {
        mapping[row.key.trim()] = row.value.trim();
        examples[row.key.trim()] = row.value.trim();
      }
    }

    const input: CreateTemplateInput = {
      connection_id: connectionId,
      name: form.name.trim().toLowerCase().replace(/\s+/g, "_"),
      category: form.category,
      language: form.language.trim() || "pt_BR",
      components: buildComponents(),
      variable_mapping: mapping,
      variable_examples: examples,
    };

    try {
      await create.mutateAsync(input);
      toast.success("Template criado e enviado para aprovação da Meta.");
      setCreateOpen(false);
      setForm(DEFAULT_FORM);
    } catch (err: any) {
      toast.error(`Erro: ${err?.message ?? "Tente novamente."}`);
    }
  }

  async function handleSync() {
    if (!connectionId) {
      toast.error("Selecione uma conexão primeiro.");
      return;
    }
    try {
      const result = await listFromMeta.mutateAsync();
      toast.success(`${result.synced} template(s) sincronizado(s).`);
    } catch (err: any) {
      toast.error(`Erro ao sincronizar: ${err?.message ?? "Tente novamente."}`);
    }
  }

  async function handleDelete(templateId: string, templateName: string) {
    if (!window.confirm(`Excluir o template "${templateName}"?`)) return;
    try {
      await remove.mutateAsync({ templateId });
      toast.success("Template excluído.");
    } catch (err: any) {
      toast.error(`Erro ao excluir: ${err?.message ?? "Tente novamente."}`);
    }
  }

  return (
    <div className="space-y-6">
      {/* ── Header ── */}
      <div className="flex flex-col sm:flex-row sm:items-center gap-4">
        <div className="flex-1">
          <h2 className="text-lg font-semibold">Templates WhatsApp</h2>
          <p className="text-sm text-muted-foreground mt-0.5">
            Gerencie templates aprovados pela Meta para envios em massa.
          </p>
        </div>

        <div className="flex flex-wrap gap-2 items-center">
          {/* Connection picker */}
          {connections.length > 0 && (
            <Select
              value={connectionId}
              onValueChange={setSelectedConnectionId}
            >
              <SelectTrigger className="w-52">
                <SelectValue placeholder="Selecione a conexão" />
              </SelectTrigger>
              <SelectContent>
                {connections.map((c) => (
                  <SelectItem key={c.id} value={c.id}>
                    {c.label ?? c.waba_id}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          )}

          <Button
            variant="outline"
            size="sm"
            onClick={handleSync}
            disabled={listFromMeta.isPending || !connectionId}
          >
            {listFromMeta.isPending ? (
              <Loader2 className="h-4 w-4 mr-1.5 animate-spin" />
            ) : (
              <RefreshCw className="h-4 w-4 mr-1.5" />
            )}
            Sincronizar
          </Button>

          <Button size="sm" onClick={() => setCreateOpen(true)} disabled={!connectionId}>
            <Plus className="h-4 w-4 mr-1.5" />
            Novo template
          </Button>
        </div>
      </div>

      {/* ── No connections state ── */}
      {!connectionsQuery.isLoading && connections.length === 0 && (
        <Card>
          <CardContent className="py-12 text-center text-muted-foreground">
            <p className="text-sm font-medium">Nenhuma conexão Meta encontrada.</p>
            <p className="text-xs mt-1">
              Configure uma conexão WhatsApp Business nas Integrações antes de usar os templates.
            </p>
          </CardContent>
        </Card>
      )}

      {/* ── Templates table ── */}
      {connections.length > 0 && (
        <>
          {isLoading ? (
            <div className="flex items-center justify-center min-h-[200px]">
              <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
            </div>
          ) : templates.length === 0 ? (
            <Card>
              <CardContent className="py-12 text-center text-muted-foreground">
                <p className="text-sm">Nenhum template encontrado.</p>
                <p className="text-xs mt-1">
                  Clique em "Sincronizar" para importar templates da Meta ou crie um novo.
                </p>
              </CardContent>
            </Card>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Nome</TableHead>
                  <TableHead className="w-28">Categoria</TableHead>
                  <TableHead className="w-20">Idioma</TableHead>
                  <TableHead className="w-32">Status</TableHead>
                  <TableHead className="w-16 text-right">Ações</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {templates.map((t) => (
                  <TableRow key={t.id}>
                    <TableCell className="font-medium text-sm">{t.name}</TableCell>
                    <TableCell>
                      <Badge variant="outline">{t.category}</Badge>
                    </TableCell>
                    <TableCell className="text-sm text-muted-foreground">{t.language}</TableCell>
                    <TableCell>
                      <Badge className={cn("border text-xs", statusColor(t.status))}>
                        {statusLabel(t.status)}
                      </Badge>
                    </TableCell>
                    <TableCell className="text-right">
                      <Button
                        variant="ghost"
                        size="icon"
                        className="hover:text-destructive"
                        onClick={() => handleDelete(t.id, t.name)}
                        disabled={remove.isPending}
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </Button>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </>
      )}

      {/* ── Create dialog ── */}
      <Dialog open={createOpen} onOpenChange={setCreateOpen}>
        <DialogContent className="max-w-xl max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>Novo Template WhatsApp</DialogTitle>
          </DialogHeader>

          <div className="space-y-4 py-2">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="space-y-1.5">
                <Label>Nome do template *</Label>
                <Input
                  value={form.name}
                  onChange={(e) => setField("name", e.target.value)}
                  placeholder="confirmacao_agendamento"
                />
                <p className="text-[10px] text-muted-foreground">
                  Apenas letras minúsculas, números e underscore.
                </p>
              </div>
              <div className="space-y-1.5">
                <Label>Idioma</Label>
                <Input
                  value={form.language}
                  onChange={(e) => setField("language", e.target.value)}
                  placeholder="pt_BR"
                />
              </div>
            </div>

            <div className="space-y-1.5">
              <Label>Categoria *</Label>
              <Select
                value={form.category}
                onValueChange={(v) => setField("category", v as TemplateCategory)}
              >
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {CATEGORY_OPTIONS.map((c) => (
                    <SelectItem key={c.value} value={c.value}>
                      {c.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            <div className="space-y-1.5">
              <Label>Tipo de cabeçalho</Label>
              <Select value={form.headerType} onValueChange={(v) => setField("headerType", v)}>
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {HEADER_TYPE_OPTIONS.map((o) => (
                    <SelectItem key={o.value} value={o.value}>
                      {o.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            {form.headerType !== "none" && (
              <div className="space-y-1.5">
                <Label>Conteúdo do cabeçalho</Label>
                <Input
                  value={form.headerContent}
                  onChange={(e) => setField("headerContent", e.target.value)}
                  placeholder={form.headerType === "TEXT" ? "Texto do cabeçalho" : "URL da mídia"}
                />
              </div>
            )}

            <div className="space-y-1.5">
              <Label>Corpo da mensagem *</Label>
              <Textarea
                value={form.body}
                onChange={(e) => setField("body", e.target.value)}
                rows={4}
                placeholder="Olá {{1}}, seu agendamento está confirmado para {{2}}."
              />
              <p className="text-[10px] text-muted-foreground">
                Use {"{{1}}, {{2}}"} para variáveis.
              </p>
            </div>

            <div className="space-y-1.5">
              <Label>Rodapé (opcional)</Label>
              <Input
                value={form.footer}
                onChange={(e) => setField("footer", e.target.value)}
                placeholder="Não responda a esta mensagem."
              />
            </div>

            {/* Variable mapping */}
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <Label>Mapeamento de variáveis</Label>
                <Button variant="ghost" size="sm" onClick={addMappingRow}>
                  <Plus className="h-3.5 w-3.5 mr-1" />
                  Adicionar
                </Button>
              </div>
              {form.variableMapping.length === 0 && (
                <p className="text-xs text-muted-foreground">
                  Nenhuma variável mapeada. Adicione para vincular {"{{1}}"} a campos do CRM.
                </p>
              )}
              {form.variableMapping.map((row, i) => (
                <div key={i} className="flex gap-2 items-center">
                  <Input
                    value={row.key}
                    onChange={(e) => updateMappingRow(i, "key", e.target.value)}
                    placeholder="1"
                    className="w-16"
                  />
                  <span className="text-muted-foreground text-sm">→</span>
                  <Input
                    value={row.value}
                    onChange={(e) => updateMappingRow(i, "value", e.target.value)}
                    placeholder="customer.name"
                    className="flex-1"
                  />
                  <Button
                    variant="ghost"
                    size="icon"
                    className="hover:text-destructive shrink-0"
                    onClick={() => removeMappingRow(i)}
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </Button>
                </div>
              ))}
            </div>
          </div>

          <DialogFooter>
            <Button
              variant="outline"
              onClick={() => {
                setCreateOpen(false);
                setForm(DEFAULT_FORM);
              }}
            >
              Cancelar
            </Button>
            <Button onClick={handleCreate} disabled={create.isPending}>
              {create.isPending && <Loader2 className="h-4 w-4 mr-2 animate-spin" />}
              Criar template
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
