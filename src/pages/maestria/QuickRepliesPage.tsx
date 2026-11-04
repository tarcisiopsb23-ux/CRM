/**
 * QuickRepliesPage
 *
 * CRUD de respostas rápidas da agência (agency_quick_replies).
 * Opera por organization_id — sem client_id.
 */

import { useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/lib/supabase";
import { useOrganization } from "@/hooks/useOrganization";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Switch } from "@/components/ui/switch";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { Plus, Pencil, Trash2, Loader2 } from "lucide-react";
import { toast } from "sonner";

// ── Types ─────────────────────────────────────────────────────────────────────

interface AgencyQuickReply {
  id: string;
  organization_id: string;
  shortcut: string;
  content: string;
  category: string | null;
  active: boolean;
  created_at: string;
  updated_at: string;
}

// ── Page ──────────────────────────────────────────────────────────────────────

export function QuickRepliesPage() {
  const organizationId = useOrganization();
  const qc = useQueryClient();
  const queryKey = ["agency_quick_replies", organizationId];

  // ── Query ──────────────────────────────────────────────────────────────────
  const { data: replies = [], isLoading } = useQuery<AgencyQuickReply[]>({
    queryKey,
    queryFn: async () => {
      const { data, error } = await supabase
        .from("agency_quick_replies" as any)
        .select("*")
        .eq("organization_id", organizationId!)
        .order("shortcut");
      if (error) throw error;
      return (data ?? []) as AgencyQuickReply[];
    },
    enabled: !!organizationId,
    staleTime: 30_000,
  });

  // ── Mutations ──────────────────────────────────────────────────────────────
  const insertMutation = useMutation({
    mutationFn: async (input: {
      shortcut: string;
      content: string;
      category: string | null;
    }) => {
      if (!organizationId) throw new Error("organization_id não disponível");
      const { error } = await supabase.from("agency_quick_replies" as any).insert({
        organization_id: organizationId,
        shortcut: input.shortcut,
        content: input.content,
        category: input.category,
        active: true,
      });
      if (error) throw error;
    },
    onSuccess: () => qc.invalidateQueries({ queryKey }),
  });

  const updateMutation = useMutation({
    mutationFn: async (input: {
      id: string;
      shortcut?: string;
      content?: string;
      category?: string | null;
      active?: boolean;
    }) => {
      const { id, ...fields } = input;
      const { error } = await supabase
        .from("agency_quick_replies" as any)
        .update(fields)
        .eq("id", id)
        .eq("organization_id", organizationId!);
      if (error) throw error;
    },
    onSuccess: () => qc.invalidateQueries({ queryKey }),
  });

  const deleteMutation = useMutation({
    mutationFn: async (id: string) => {
      const { error } = await supabase
        .from("agency_quick_replies" as any)
        .delete()
        .eq("id", id)
        .eq("organization_id", organizationId!);
      if (error) throw error;
    },
    onSuccess: () => qc.invalidateQueries({ queryKey }),
  });

  // ── Dialog state ───────────────────────────────────────────────────────────
  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState<AgencyQuickReply | null>(null);
  const [shortcut, setShortcut] = useState("");
  const [content, setContent] = useState("");
  const [category, setCategory] = useState("");
  const [shortcutError, setShortcutError] = useState("");

  function openNew() {
    setEditing(null);
    setShortcut("");
    setContent("");
    setCategory("");
    setShortcutError("");
    setOpen(true);
  }

  function openEdit(reply: AgencyQuickReply) {
    setEditing(reply);
    setShortcut(reply.shortcut);
    setContent(reply.content);
    setCategory(reply.category ?? "");
    setShortcutError("");
    setOpen(true);
  }

  function validateShortcut(value: string) {
    if (!value.startsWith("/")) {
      setShortcutError("O atalho deve começar com /");
      return false;
    }
    setShortcutError("");
    return true;
  }

  async function handleSave() {
    if (!validateShortcut(shortcut)) return;
    if (!content.trim()) {
      toast.error("O conteúdo é obrigatório.");
      return;
    }

    try {
      if (editing) {
        await updateMutation.mutateAsync({
          id: editing.id,
          shortcut: shortcut.trim(),
          content: content.trim(),
          category: category.trim() || null,
        });
        toast.success("Resposta rápida atualizada.");
      } else {
        await insertMutation.mutateAsync({
          shortcut: shortcut.trim(),
          content: content.trim(),
          category: category.trim() || null,
        });
        toast.success("Resposta rápida criada.");
      }
      setOpen(false);
    } catch (err: any) {
      toast.error(err?.message ?? "Erro ao salvar.");
    }
  }

  async function handleDelete(reply: AgencyQuickReply) {
    if (!window.confirm(`Excluir a resposta rápida "${reply.shortcut}"?`)) return;
    try {
      await deleteMutation.mutateAsync(reply.id);
      toast.success("Resposta rápida excluída.");
    } catch (err: any) {
      toast.error(err?.message ?? "Erro ao excluir.");
    }
  }

  async function handleToggle(reply: AgencyQuickReply) {
    try {
      await updateMutation.mutateAsync({ id: reply.id, active: !reply.active });
    } catch (err: any) {
      toast.error(err?.message ?? "Erro.");
    }
  }

  if (isLoading) {
    return (
      <div className="flex items-center justify-center min-h-[300px]">
        <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {/* ── Header ── */}
      <div className="flex items-center justify-between">
        <div>
          <h2 className="text-lg font-semibold">Respostas Rápidas</h2>
          <p className="text-sm text-muted-foreground mt-0.5">
            Atalhos que o agente pode usar para responder rapidamente nos canais da agência.
          </p>
        </div>
        <Button size="sm" onClick={openNew}>
          <Plus className="h-4 w-4 mr-1.5" />
          Nova resposta
        </Button>
      </div>

      {/* ── Table ── */}
      {replies.length === 0 ? (
        <div className="border border-dashed rounded-lg p-12 text-center text-muted-foreground">
          <p className="text-sm font-medium">Nenhuma resposta rápida cadastrada.</p>
          <p className="text-xs mt-1">
            Crie atalhos começando com / para facilitar o atendimento.
          </p>
          <Button variant="outline" size="sm" className="mt-4" onClick={openNew}>
            <Plus className="h-4 w-4 mr-1.5" />
            Criar primeira resposta
          </Button>
        </div>
      ) : (
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead className="w-32">Atalho</TableHead>
              <TableHead>Conteúdo</TableHead>
              <TableHead className="hidden md:table-cell w-28">Categoria</TableHead>
              <TableHead className="w-16 text-center">Ativa</TableHead>
              <TableHead className="w-20 text-right">Ações</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {replies.map((r) => (
              <TableRow key={r.id}>
                <TableCell>
                  <code className="bg-muted px-1.5 py-0.5 rounded text-xs font-mono">
                    {r.shortcut}
                  </code>
                </TableCell>
                <TableCell className="max-w-xs">
                  <p className="text-sm truncate">
                    {r.content.length > 80 ? r.content.slice(0, 80) + "…" : r.content}
                  </p>
                </TableCell>
                <TableCell className="hidden md:table-cell">
                  {r.category ? (
                    <Badge variant="outline">{r.category}</Badge>
                  ) : (
                    <span className="text-muted-foreground text-xs">—</span>
                  )}
                </TableCell>
                <TableCell className="text-center">
                  <Switch
                    checked={r.active}
                    onCheckedChange={() => handleToggle(r)}
                    disabled={updateMutation.isPending}
                  />
                </TableCell>
                <TableCell className="text-right">
                  <div className="flex items-center justify-end gap-1">
                    <Button variant="ghost" size="icon" onClick={() => openEdit(r)}>
                      <Pencil className="h-3.5 w-3.5" />
                    </Button>
                    <Button
                      variant="ghost"
                      size="icon"
                      className="hover:text-destructive"
                      onClick={() => handleDelete(r)}
                      disabled={deleteMutation.isPending}
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </Button>
                  </div>
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      )}

      {/* ── Dialog ── */}
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle>
              {editing ? "Editar resposta rápida" : "Nova resposta rápida"}
            </DialogTitle>
          </DialogHeader>

          <div className="space-y-4">
            <div className="space-y-1.5">
              <Label htmlFor="shortcut">Atalho *</Label>
              <Input
                id="shortcut"
                value={shortcut}
                onChange={(e) => {
                  setShortcut(e.target.value);
                  if (e.target.value) validateShortcut(e.target.value);
                }}
                placeholder="/saudacao"
              />
              {shortcutError && (
                <p className="text-xs text-destructive">{shortcutError}</p>
              )}
              <p className="text-xs text-muted-foreground">
                Deve começar com / — ex: /boas_vindas
              </p>
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="content">Conteúdo *</Label>
              <Textarea
                id="content"
                value={content}
                onChange={(e) => setContent(e.target.value)}
                rows={3}
                placeholder="Olá! Como posso ajudá-lo hoje?"
              />
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="cat">Categoria (opcional)</Label>
              <Input
                id="cat"
                value={category}
                onChange={(e) => setCategory(e.target.value)}
                placeholder="atendimento"
              />
            </div>
          </div>

          <DialogFooter>
            <Button variant="outline" onClick={() => setOpen(false)}>
              Cancelar
            </Button>
            <Button
              onClick={handleSave}
              disabled={insertMutation.isPending || updateMutation.isPending}
            >
              {(insertMutation.isPending || updateMutation.isPending) && (
                <Loader2 className="h-3.5 w-3.5 mr-1.5 animate-spin" />
              )}
              Salvar
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
