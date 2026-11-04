/**
 * KnowledgeBasePage
 *
 * Base de conhecimento por cliente: FAQ, Políticas, Serviços e Horários.
 */

import { useState } from "react";
import { useOutletContext } from "react-router-dom";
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
import type { MaestriaOutletContext } from "./MaestriaLayout";
import type {
  KnowledgeFaq,
  KnowledgePolicy,
  KnowledgeService,
  KnowledgeSchedule,
} from "@/hooks/useMaestriaKnowledge";

// ── Days ──────────────────────────────────────────────────────────────────────

const DAY_NAMES = ["Domingo", "Segunda", "Terça", "Quarta", "Quinta", "Sexta", "Sábado"];

// ── FAQ Tab ───────────────────────────────────────────────────────────────────

function FaqTab({
  clientId,
  organizationId,
  faqs,
  addFaq,
  updateFaq,
  deleteFaq,
}: {
  clientId: string;
  organizationId: string;
  faqs: KnowledgeFaq[];
  addFaq: ReturnType<typeof useMaestriaKnowledge>["addFaq"];
  updateFaq: ReturnType<typeof useMaestriaKnowledge>["updateFaq"];
  deleteFaq: ReturnType<typeof useMaestriaKnowledge>["deleteFaq"];
}) {
  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState<KnowledgeFaq | null>(null);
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

  function openEdit(faq: KnowledgeFaq) {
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
        await updateFaq.mutateAsync({
          id: editing.id,
          question: question.trim(),
          answer: answer.trim(),
          category: category || null,
          priority,
        });
        toast.success("FAQ atualizado.");
      } else {
        await addFaq.mutateAsync({
          client_id: clientId,
          organization_id: organizationId,
          question: question.trim(),
          answer: answer.trim(),
          keywords: [],
          category: category || null,
          priority,
          active: true,
        });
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

  async function handleToggleActive(faq: KnowledgeFaq) {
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
  clientId,
  organizationId,
  policies,
  addPolicy,
  updatePolicy,
  deletePolicy,
}: {
  clientId: string;
  organizationId: string;
  policies: KnowledgePolicy[];
  addPolicy: ReturnType<typeof useMaestriaKnowledge>["addPolicy"];
  updatePolicy: ReturnType<typeof useMaestriaKnowledge>["updatePolicy"];
  deletePolicy: ReturnType<typeof useMaestriaKnowledge>["deletePolicy"];
}) {
  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState<KnowledgePolicy | null>(null);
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

  function openEdit(policy: KnowledgePolicy) {
    setEditing(policy);
    setTitle(policy.title);
    setContent(policy.content);
    setPolicyType(policy.policy_type);
    setOpen(true);
  }

  async function handleSave() {
    if (!title.trim() || !content.trim()) {
      toast.error("Título e conteúdo são obrigatórios.");
      return;
    }
    try {
      if (editing) {
        await updatePolicy.mutateAsync({ id: editing.id, title: title.trim(), content: content.trim(), policy_type: policyType });
        toast.success("Política atualizada.");
      } else {
        await addPolicy.mutateAsync({
          client_id: clientId,
          organization_id: organizationId,
          title: title.trim(),
          content: content.trim(),
          policy_type: policyType,
          active: true,
        });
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

  async function handleToggle(policy: KnowledgePolicy) {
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
                    {POLICY_TYPES.find((t) => t.value === p.policy_type)?.label ?? p.policy_type}
                  </Badge>
                </TableCell>
                <TableCell className="text-center">
                  <Switch checked={p.active} onCheckedChange={() => handleToggle(p)} disabled={updatePolicy.isPending} />
                </TableCell>
                <TableCell className="text-right">
                  <div className="flex items-center justify-end gap-1">
                    <Button variant="ghost" size="icon" onClick={() => openEdit(p)}>
                      <Pencil className="h-3.5 w-3.5" />
                    </Button>
                    <Button variant="ghost" size="icon" className="hover:text-destructive" onClick={() => handleDelete(p.id)}>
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
              <Input value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Política de devolução" />
            </div>
            <div className="space-y-1.5">
              <Label>Tipo</Label>
              <Select value={policyType} onValueChange={(v) => setPolicyType(v as PolicyType)}>
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {POLICY_TYPES.map((t) => (
                    <SelectItem key={t.value} value={t.value}>{t.label}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1.5">
              <Label>Conteúdo *</Label>
              <Textarea value={content} onChange={(e) => setContent(e.target.value)} rows={4} placeholder="Descreva a política…" />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setOpen(false)}>Cancelar</Button>
            <Button onClick={handleSave} disabled={addPolicy.isPending || updatePolicy.isPending}>
              {(addPolicy.isPending || updatePolicy.isPending) && <Loader2 className="h-3.5 w-3.5 mr-1.5 animate-spin" />}
              Salvar
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

// ── Services Tab ──────────────────────────────────────────────────────────────

function ServicesTab({
  clientId,
  organizationId,
  services,
  addService,
  updateService,
  deleteService,
}: {
  clientId: string;
  organizationId: string;
  services: KnowledgeService[];
  addService: ReturnType<typeof useMaestriaKnowledge>["addService"];
  updateService: ReturnType<typeof useMaestriaKnowledge>["updateService"];
  deleteService: ReturnType<typeof useMaestriaKnowledge>["deleteService"];
}) {
  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState<KnowledgeService | null>(null);
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [priceInfo, setPriceInfo] = useState("");
  const [durationInfo, setDurationInfo] = useState("");
  const [category, setCategory] = useState("");

  function openNew() {
    setEditing(null);
    setName("");
    setDescription("");
    setPriceInfo("");
    setDurationInfo("");
    setCategory("");
    setOpen(true);
  }

  function openEdit(service: KnowledgeService) {
    setEditing(service);
    setName(service.name);
    setDescription(service.description);
    setPriceInfo(service.price_info ?? "");
    setDurationInfo(service.duration_info ?? "");
    setCategory(service.category ?? "");
    setOpen(true);
  }

  async function handleSave() {
    if (!name.trim()) {
      toast.error("Nome é obrigatório.");
      return;
    }
    try {
      if (editing) {
        await updateService.mutateAsync({
          id: editing.id,
          name: name.trim(),
          description: description.trim(),
          price_info: priceInfo || null,
          duration_info: durationInfo || null,
          category: category || null,
        });
        toast.success("Serviço atualizado.");
      } else {
        await addService.mutateAsync({
          client_id: clientId,
          organization_id: organizationId,
          name: name.trim(),
          description: description.trim(),
          price_info: priceInfo || null,
          duration_info: durationInfo || null,
          availability: null,
          category: category || null,
          keywords: [],
          active: true,
        });
        toast.success("Serviço adicionado.");
      }
      setOpen(false);
    } catch (err: any) {
      toast.error(err?.message ?? "Erro ao salvar.");
    }
  }

  async function handleDelete(id: string) {
    if (!window.confirm("Excluir este serviço?")) return;
    try {
      await deleteService.mutateAsync(id);
      toast.success("Serviço excluído.");
    } catch (err: any) {
      toast.error(err?.message ?? "Erro ao excluir.");
    }
  }

  async function handleToggle(service: KnowledgeService) {
    try {
      await updateService.mutateAsync({ id: service.id, active: !service.active });
    } catch (err: any) {
      toast.error(err?.message ?? "Erro.");
    }
  }

  return (
    <div className="space-y-4">
      <div className="flex justify-end">
        <Button size="sm" onClick={openNew}>
          <Plus className="h-4 w-4 mr-1.5" />
          Novo Serviço
        </Button>
      </div>

      {services.length === 0 ? (
        <p className="text-sm text-muted-foreground text-center py-8">Nenhum serviço cadastrado.</p>
      ) : (
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Nome</TableHead>
              <TableHead className="hidden md:table-cell">Preço</TableHead>
              <TableHead className="hidden md:table-cell">Duração</TableHead>
              <TableHead className="w-16 text-center">Ativo</TableHead>
              <TableHead className="w-20 text-right">Ações</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {services.map((s) => (
              <TableRow key={s.id}>
                <TableCell>
                  <p className="font-medium text-sm">{s.name}</p>
                  {s.category && <Badge variant="outline" className="mt-0.5">{s.category}</Badge>}
                </TableCell>
                <TableCell className="hidden md:table-cell text-sm">{s.price_info ?? "—"}</TableCell>
                <TableCell className="hidden md:table-cell text-sm">{s.duration_info ?? "—"}</TableCell>
                <TableCell className="text-center">
                  <Switch checked={s.active} onCheckedChange={() => handleToggle(s)} disabled={updateService.isPending} />
                </TableCell>
                <TableCell className="text-right">
                  <div className="flex items-center justify-end gap-1">
                    <Button variant="ghost" size="icon" onClick={() => openEdit(s)}>
                      <Pencil className="h-3.5 w-3.5" />
                    </Button>
                    <Button variant="ghost" size="icon" className="hover:text-destructive" onClick={() => handleDelete(s.id)}>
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
            <DialogTitle>{editing ? "Editar Serviço" : "Novo Serviço"}</DialogTitle>
          </DialogHeader>
          <div className="space-y-4">
            <div className="space-y-1.5">
              <Label>Nome *</Label>
              <Input value={name} onChange={(e) => setName(e.target.value)} placeholder="Corte de cabelo" />
            </div>
            <div className="space-y-1.5">
              <Label>Descrição</Label>
              <Textarea value={description} onChange={(e) => setDescription(e.target.value)} rows={2} placeholder="Breve descrição do serviço…" />
            </div>
            <div className="grid grid-cols-2 gap-4">
              <div className="space-y-1.5">
                <Label>Informação de preço</Label>
                <Input value={priceInfo} onChange={(e) => setPriceInfo(e.target.value)} placeholder="A partir de R$ 50" />
              </div>
              <div className="space-y-1.5">
                <Label>Duração</Label>
                <Input value={durationInfo} onChange={(e) => setDurationInfo(e.target.value)} placeholder="30-45 minutos" />
              </div>
            </div>
            <div className="space-y-1.5">
              <Label>Categoria</Label>
              <Input value={category} onChange={(e) => setCategory(e.target.value)} placeholder="cabelo" />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setOpen(false)}>Cancelar</Button>
            <Button onClick={handleSave} disabled={addService.isPending || updateService.isPending}>
              {(addService.isPending || updateService.isPending) && <Loader2 className="h-3.5 w-3.5 mr-1.5 animate-spin" />}
              Salvar
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

// ── Schedules Tab ─────────────────────────────────────────────────────────────

function SchedulesTab({
  clientId,
  organizationId,
  schedules,
  saveSchedule,
}: {
  clientId: string;
  organizationId: string;
  schedules: KnowledgeSchedule[];
  saveSchedule: ReturnType<typeof useMaestriaKnowledge>["saveSchedule"];
}) {
  // Build local state: 7 days indexed 0-6
  const [rows, setRows] = useState<
    Array<{ day: number; opens: string; closes: string; closed: boolean; notes: string }>
  >(() =>
    Array.from({ length: 7 }, (_, i) => {
      const existing = schedules.find((s) => s.day_of_week === i);
      return {
        day: i,
        opens: existing?.opens_at ?? "09:00",
        closes: existing?.closes_at ?? "18:00",
        closed: existing?.is_closed ?? (i === 0 || i === 6),
        notes: existing?.notes ?? "",
      };
    })
  );

  function update(day: number, field: string, value: unknown) {
    setRows((prev) =>
      prev.map((r) => (r.day === day ? { ...r, [field]: value } : r))
    );
  }

  async function handleSave() {
    try {
      await Promise.all(
        rows.map((r) =>
          saveSchedule.mutateAsync({
            client_id: clientId,
            organization_id: organizationId,
            day_of_week: r.day,
            opens_at: r.closed ? null : r.opens || null,
            closes_at: r.closed ? null : r.closes || null,
            is_closed: r.closed,
            notes: r.notes || null,
          })
        )
      );
      toast.success("Horários salvos com sucesso!");
    } catch (err: any) {
      toast.error(err?.message ?? "Erro ao salvar horários.");
    }
  }

  return (
    <div className="space-y-4">
      <div className="border rounded-lg overflow-hidden">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead className="w-28">Dia</TableHead>
              <TableHead className="w-20 text-center">Fechado</TableHead>
              <TableHead>Abre</TableHead>
              <TableHead>Fecha</TableHead>
              <TableHead className="hidden md:table-cell">Observações</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.map((row) => (
              <TableRow key={row.day} className={row.closed ? "opacity-50" : ""}>
                <TableCell className="font-medium text-sm">{DAY_NAMES[row.day]}</TableCell>
                <TableCell className="text-center">
                  <Switch
                    checked={row.closed}
                    onCheckedChange={(v) => update(row.day, "closed", v)}
                  />
                </TableCell>
                <TableCell>
                  <Input
                    type="time"
                    value={row.opens}
                    onChange={(e) => update(row.day, "opens", e.target.value)}
                    disabled={row.closed}
                    className="w-32"
                  />
                </TableCell>
                <TableCell>
                  <Input
                    type="time"
                    value={row.closes}
                    onChange={(e) => update(row.day, "closes", e.target.value)}
                    disabled={row.closed}
                    className="w-32"
                  />
                </TableCell>
                <TableCell className="hidden md:table-cell">
                  <Input
                    value={row.notes}
                    onChange={(e) => update(row.day, "notes", e.target.value)}
                    placeholder="Observações…"
                    disabled={row.closed}
                    className="max-w-xs"
                  />
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>

      <div className="flex justify-end">
        <Button onClick={handleSave} disabled={saveSchedule.isPending}>
          {saveSchedule.isPending ? (
            <>
              <Loader2 className="h-4 w-4 mr-2 animate-spin" />
              Salvando…
            </>
          ) : (
            "Salvar Horários"
          )}
        </Button>
      </div>
    </div>
  );
}

// ── Page ──────────────────────────────────────────────────────────────────────

export function KnowledgeBasePage() {
  const { clientId, organizationId } = useOutletContext<MaestriaOutletContext>();
  const {
    faqs,
    policies,
    services,
    schedules,
    isLoading,
    addFaq,
    updateFaq,
    deleteFaq,
    addPolicy,
    updatePolicy,
    deletePolicy,
    addService,
    updateService,
    deleteService,
    saveSchedule,
  } = useMaestriaKnowledge(clientId, organizationId);

  if (isLoading) {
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
          Informações que o agente usa para responder perguntas dos clientes.
        </p>
      </div>

      <Tabs defaultValue="faq">
        <TabsList>
          <TabsTrigger value="faq">FAQ ({faqs.length})</TabsTrigger>
          <TabsTrigger value="politicas">Políticas ({policies.length})</TabsTrigger>
          <TabsTrigger value="servicos">Serviços ({services.length})</TabsTrigger>
          <TabsTrigger value="horarios">Horários</TabsTrigger>
        </TabsList>

        <TabsContent value="faq" className="mt-4">
          <FaqTab
            clientId={clientId}
            organizationId={organizationId}
            faqs={faqs}
            addFaq={addFaq}
            updateFaq={updateFaq}
            deleteFaq={deleteFaq}
          />
        </TabsContent>

        <TabsContent value="politicas" className="mt-4">
          <PoliciesTab
            clientId={clientId}
            organizationId={organizationId}
            policies={policies}
            addPolicy={addPolicy}
            updatePolicy={updatePolicy}
            deletePolicy={deletePolicy}
          />
        </TabsContent>

        <TabsContent value="servicos" className="mt-4">
          <ServicesTab
            clientId={clientId}
            organizationId={organizationId}
            services={services}
            addService={addService}
            updateService={updateService}
            deleteService={deleteService}
          />
        </TabsContent>

        <TabsContent value="horarios" className="mt-4">
          <SchedulesTab
            clientId={clientId}
            organizationId={organizationId}
            schedules={schedules}
            saveSchedule={saveSchedule}
          />
        </TabsContent>
      </Tabs>
    </div>
  );
}
