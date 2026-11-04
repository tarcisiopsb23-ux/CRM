/**
 * KnowledgeBasePage
 *
 * Base de conhecimento da agência: FAQ e Políticas.
 * Opera sobre agency_knowledge_faqs e agency_knowledge_policies.
 */

import { useState } from "react";
import { useMaestriaKnowledge } from "@/hooks/useMaestriaKnowledge";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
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
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { toast } from "sonner";
import { Plus, Pencil, Trash2, Loader2 } from "lucide-react";
import type {
  AgencyKnowledgeFaq,
  AgencyKnowledgePolicy,
  FaqInsert,
  FaqUpdate,
  PolicyInsert,
  PolicyUpdate,
} from "@/hooks/useMaestriaKnowledge";

// ── FAQ Tab ───────────────────────────────────────────────────────────────────

function FaqTab({
  faqs,
  addFaq,
  updateFaq,
  deleteFaq,
}: {
  faqs: AgencyKnowledgeFaq[];
  addFaq: ReturnType<typeof useMaestriaKnowledge>["addFaq"];
  updateFaq: ReturnType<typeof useMaestriaKnowledge>["updateFaq"];
  deleteFaq: ReturnType<typeof useMaestriaKnowledge>["deleteFaq"];
}) {
  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState<AgencyKnowledgeFaq | null>(null);
  const [question, setQuestion] = useState("");
  const [answer, setAnswer] = useState("");
  const [category, setCategory] = useState("");
  const [priority, setPriority] = useState(0);

  function openNew() {
    setEditing(null);
    setQuestion("");
    setAnswer("");
    setCategory("");
    setPriority(0);
    setOpen(true);
  }

  function openEdit(faq: AgencyKnowledgeFaq) {
    setEditing(faq);
    setQuestion(faq.question);
    setAnswer(faq.answer);
    setCategory(faq.category ?? "");
    setPriority(faq.priority);
    setOpen(true);
  }

  async function handleSave() {
    if (!question.trim() || !answer.trim()) {
      toast.error("Pergunta e resposta são obrigatórias.");
      return;
    }
    try {
      if (editing) {
        const update: { id: string } & FaqUpdate = {
          id: editing.id,
          question: question.trim(),
          answer: answer.trim(),
          category: category || null,
          priority,
        };
        await updateFaq.mutateAsync(update);
        toast.success("FAQ atualizado.");
      } else {
        const insert: FaqInsert = {
          question: question.trim(),
          answer: answer.trim(),
          category: category || null,
          priority,
          active: true,
        };
        await addFaq.mutateAsync(insert);
        toast.success("FAQ adicionado.");
      }
      setOpen(false);
    } catch (err: any) {
      toast.error(err?.message ?? "Erro ao salvar.");
    }
  }

  async function handleDelete(id: string) {
    if (!window.confirm("Excluir este FAQ?")) return;
    try {
      await deleteFaq.mutateAsync(id);
      toast.success("FAQ excluído.");
    } catch (err: any) {
      toast.error(err?.message ?? "Erro ao excluir.");
    }
  }

  async function handleToggleActive(faq: AgencyKnowledgeFaq) {
    try {
      await updateFaq.mutateAsync({ id: faq.id, active: !faq.active });
    } catch (err: any) {
      toast.error(err?.message ?? "Erro.");
    }
  }

  return (
    <div className="space-y-4">
      <div className="flex justify-end">
        <Button size="sm" onClick={openNew}>
          <Plus className="h-4 w-4 mr-1.5" />
          Novo FAQ
        </Button>
      </div>

      {faqs.length === 0 ? (
        <p className="text-sm text-muted-foreground text-center py-8">
          Nenhuma pergunta frequente cadastrada.
        </p>
      ) : (
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Pergunta</TableHead>
              <TableHead className="hidden md:table-cell">Categoria</TableHead>
              <TableHead className="w-16 text-center">Ativo</TableHead>
              <TableHead className="w-20 text-right">Ações</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {faqs.map((faq) => (
              <TableRow key={faq.id}>
                <TableCell className="max-w-xs">
                  <p className="font-medium text-sm truncate">{faq.question}</p>
                  <p className="text-xs text-muted-foreground truncate">{faq.answer}</p>
                </TableCell>
                <TableCell className="hidden md:table-cell">
                  {faq.category ? (
                    <Badge variant="outline">{faq.category}</Badge>
                  ) : (
                    <span className="text-muted-foreground text-xs">—</span>
                  )}
                </TableCell>
                <TableCell className="text-center">
                  <Switch
                    checked={faq.active}
                    onCheckedChange={() => handleToggleActive(faq)}
                    disabled={updateFaq.isPending}
                  />
                </TableCell>
                <TableCell className="text-right">
                  <div className="flex items-center justify-end gap-1">
                    <Button variant="ghost" size="icon" onClick={() => openEdit(faq)}>
                      <Pencil className="h-3.5 w-3.5" />
                    </Button>
                    <Button
                      variant="ghost"
                      size="icon"
                      className="hover:text-destructive"
                      onClick={() => handleDelete(faq.id)}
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

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle>{editing ? "Editar FAQ" : "Novo FAQ"}</DialogTitle>
          </DialogHeader>
          <div className="space-y-4">
            <div className="space-y-1.5">
              <Label>Pergunta *</Label>
              <Input
                value={question}
                onChange={(e) => setQuestion(e.target.value)}
                placeholder="Qual é o horário de funcionamento?"
              />
            </div>
            <div className="space-y-1.5">
              <Label>Resposta *</Label>
              <Textarea
                value={answer}
                onChange={(e) => setAnswer(e.target.value)}
                rows={3}
                placeholder="Funcionamos de segunda a sexta…"
              />
            </div>
            <div className="grid grid-cols-2 gap-4">
              <div className="space-y-1.5">
                <Label>Categoria</Label>
                <Input
                  value={category}
                  onChange={(e) => setCategory(e.target.value)}
                  placeholder="geral"
                />
              </div>
              <div className="space-y-1.5">
                <Label>Prioridade</Label>
                <Input
                  type="number"
                  value={priority}
                  onChange={(e) => setPriority(Number(e.target.value))}
                  min={0}
                />
              </div>
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setOpen(false)}>
              Cancelar
            </Button>
            <Button onClick={handleSave} disabled={addFaq.isPending || updateFaq.isPending}>
              {(addFaq.isPending || updateFaq.isPending) && (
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

// ── Policies Tab ──────────────────────────────────────────────────────────────

const POLICY_TYPES = [
  { value: "devolucao",    label: "Devolução" },
  { value: "entrega",      label: "Entrega" },
  { value: "pagamento",    label: "Pagamento" },
  { value: "privacidade",  label: "Privacidade" },
  { value: "cancelamento", label: "Cancelamento" },
  { value: "geral",        label: "Geral" },
] as const;

type PolicyType = typeof POLICY_TYPES[number]["value"];

function PoliciesTab({
  policies,
  addPolicy,
  updatePolicy,
  deletePolicy,
}: {
  policies: AgencyKnowledgePolicy[];
  addPolicy: ReturnType<typeof useMaestriaKnowledge>["addPolicy"];
  updatePolicy: ReturnType<typeof useMaestriaKnowledge>["updatePolicy"];
  deletePolicy: ReturnType<typeof useMaestriaKnowledge>["deletePolicy"];
}) {
  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState<AgencyKnowledgePolicy | null>(null);
  const [title, setTitle] = useState("");
  const [content, setContent] = useState("");
  const [policyType, setPolicyType] = useState<PolicyType>("geral");

  function openNew() {
    setEditing(null);
    setTitle("");
    setContent("");
    setPolicyType("geral");
    setOpen(true);
  }

  function openEdit(policy: AgencyKnowledgePolicy) {
    setEditing(policy);
    setTitle(policy.title);
    setContent(policy.content);
    setPolicyType((policy.policy_type as PolicyType) ?? "geral");
    setOpen(true);
  }

  async function handleSave() {
    if (!title.trim() || !content.trim()) {
      toast.error("Título e conteúdo são obrigatórios.");
      return;
    }
    try {
      if (editing) {
        const update: { id: string } & PolicyUpdate = {
          id: editing.id,
          title: title.trim(),
          content: content.trim(),
          policy_type: policyType,
        };
        await updatePolicy.mutateAsync(update);
        toast.success("Política atualizada.");
      } else {
        const insert: PolicyInsert = {
          title: title.trim(),
          content: content.trim(),
          policy_type: policyType,
          active: true,
        };
        await addPolicy.mutateAsync(insert);
        toast.success("Política adicionada.");
      }
      setOpen(false);
    } catch (err: any) {
      toast.error(err?.message ?? "Erro ao salvar.");
    }
  }

  async function handleDelete(id: string) {
    if (!window.confirm("Excluir esta política?")) return;
    try {
      await deletePolicy.mutateAsync(id);
      toast.success("Política excluída.");
    } catch (err: any) {
      toast.error(err?.message ?? "Erro ao excluir.");
    }
  }

  async function handleToggle(policy: AgencyKnowledgePolicy) {
    try {
      await updatePolicy.mutateAsync({ id: policy.id, active: !policy.active });
    } catch (err: any) {
      toast.error(err?.message ?? "Erro.");
    }
  }

  return (
    <div className="space-y-4">
      <div className="flex justify-end">
        <Button size="sm" onClick={openNew}>
          <Plus className="h-4 w-4 mr-1.5" />
          Nova Política
        </Button>
      </div>

      {policies.length === 0 ? (
        <p className="text-sm text-muted-foreground text-center py-8">
          Nenhuma política cadastrada.
        </p>
      ) : (
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Título</TableHead>
              <TableHead className="w-28">Tipo</TableHead>
              <TableHead className="w-16 text-center">Ativa</TableHead>
              <TableHead className="w-20 text-right">Ações</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {policies.map((p) => (
              <TableRow key={p.id}>
                <TableCell>
                  <p className="font-medium text-sm">{p.title}</p>
                  <p className="text-xs text-muted-foreground truncate max-w-xs">{p.content}</p>
                </TableCell>
                <TableCell>
                  <Badge variant="outline">
                    {POLICY_TYPES.find((t) => t.value === p.policy_type)?.label ?? p.policy_type ?? "—"}
                  </Badge>
                </TableCell>
                <TableCell className="text-center">
                  <Switch
                    checked={p.active}
                    onCheckedChange={() => handleToggle(p)}
                    disabled={updatePolicy.isPending}
                  />
                </TableCell>
                <TableCell className="text-right">
                  <div className="flex items-center justify-end gap-1">
                    <Button variant="ghost" size="icon" onClick={() => openEdit(p)}>
                      <Pencil className="h-3.5 w-3.5" />
                    </Button>
                    <Button
                      variant="ghost"
                      size="icon"
                      className="hover:text-destructive"
                      onClick={() => handleDelete(p.id)}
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

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle>{editing ? "Editar Política" : "Nova Política"}</DialogTitle>
          </DialogHeader>
          <div className="space-y-4">
            <div className="space-y-1.5">
              <Label>Título *</Label>
              <Input
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="Política de devolução"
              />
            </div>
            <div className="space-y-1.5">
              <Label>Tipo</Label>
              <Select value={policyType} onValueChange={(v) => setPolicyType(v as PolicyType)}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  {POLICY_TYPES.map((t) => (
                    <SelectItem key={t.value} value={t.value}>{t.label}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1.5">
              <Label>Conteúdo *</Label>
              <Textarea
                value={content}
                onChange={(e) => setContent(e.target.value)}
                rows={4}
                placeholder="Descreva a política…"
              />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setOpen(false)}>Cancelar</Button>
            <Button onClick={handleSave} disabled={addPolicy.isPending || updatePolicy.isPending}>
              {(addPolicy.isPending || updatePolicy.isPending) && (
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

// ── Page ──────────────────────────────────────────────────────────────────────

export function KnowledgeBasePage() {
  const {
    faqs,
    policies,
    loading,
    addFaq,
    updateFaq,
    deleteFaq,
    addPolicy,
    updatePolicy,
    deletePolicy,
  } = useMaestriaKnowledge();

  if (loading) {
    return (
      <div className="flex items-center justify-center min-h-[300px]">
        <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <div>
        <h2 className="text-lg font-semibold">Base de Conhecimento</h2>
        <p className="text-sm text-muted-foreground">
          Informações que o agente usa para responder perguntas nos canais da agência.
        </p>
      </div>

      <Tabs defaultValue="faq">
        <TabsList>
          <TabsTrigger value="faq">FAQ ({faqs.length})</TabsTrigger>
          <TabsTrigger value="politicas">Políticas ({policies.length})</TabsTrigger>
        </TabsList>

        <TabsContent value="faq" className="mt-4">
          <FaqTab
            faqs={faqs}
            addFaq={addFaq}
            updateFaq={updateFaq}
            deleteFaq={deleteFaq}
          />
        </TabsContent>

        <TabsContent value="politicas" className="mt-4">
          <PoliciesTab
            policies={policies}
            addPolicy={addPolicy}
            updatePolicy={updatePolicy}
            deletePolicy={deletePolicy}
          />
        </TabsContent>
      </Tabs>
    </div>
  );
}
