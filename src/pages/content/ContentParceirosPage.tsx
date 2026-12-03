/**
 * ContentParceirosPage — gestão de parceiros/terceirizados do módulo de conteúdo.
 * Rota: /content/parceiros
 *
<<<<<<< HEAD
 * Permite à agência:
 *   - Listar parceiros ativos e inativos
 *   - Convidar novo parceiro (cria auth.users via Edge Function partner-invite)
 *   - Editar dados (nome, especialidade, telefone)
 *   - Desativar / reativar
 */

import { useState } from "react";
import { Button }    from "@/components/ui/button";
import { Input }     from "@/components/ui/input";
import { Badge }     from "@/components/ui/badge";
=======
 * Dois tipos de parceiro:
 *   'agency' → Parceiro da Agência: vinculado a fornecedor existente.
 *              Seleciona o fornecedor, confirma o e-mail e conclui o convite.
 *   'client' → Parceiro do Cliente: contratado diretamente pelo cliente.
 *              Formulário manual simples, vinculado a um cliente específico.
 */

import { useState } from "react";
import { Button }   from "@/components/ui/button";
import { Input }    from "@/components/ui/input";
import { Badge }    from "@/components/ui/badge";
>>>>>>> maestria/main
import { Card, CardContent } from "@/components/ui/card";
import {
  Dialog, DialogContent, DialogHeader, DialogTitle,
} from "@/components/ui/dialog";
import {
  Form, FormControl, FormField, FormItem, FormLabel, FormMessage,
} from "@/components/ui/form";
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from "@/components/ui/select";
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
<<<<<<< HEAD
import {
  Plus, Search, MoreVertical, UserX, UserCheck, Pencil, Copy, Loader2, Users,
=======
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  Plus, Search, MoreVertical, UserX, UserCheck, Pencil, Copy,
  Loader2, Users, Truck, User, CheckCircle2, Mail,
>>>>>>> maestria/main
} from "lucide-react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { toast } from "sonner";
import { format, parseISO } from "date-fns";
import { ptBR } from "date-fns/locale";
import { cn } from "@/lib/utils";
<<<<<<< HEAD
import { usePartnerUsers, type PartnerUser } from "@/hooks/usePartnerUsers";

// ── Schema ────────────────────────────────────────────────────────────────────

const inviteSchema = z.object({
=======
import { useOrganization }  from "@/hooks/useOrganization";
import { useClients }       from "@/hooks/useClients";
import { useSuppliers }     from "@/hooks/useSuppliers";
import {
  usePartnerUsers,
  type PartnerUser,
  type PartnerSpecialty,
} from "@/hooks/usePartnerUsers";

// ── Schemas ───────────────────────────────────────────────────────────────────

const agencySchema = z.object({
  supplier_id:  z.string().min(1, "Selecione o fornecedor"),
>>>>>>> maestria/main
  email:        z.string().email("E-mail inválido"),
  full_name:    z.string().min(2, "Nome obrigatório"),
  specialty:    z.string().optional(),
  phone:        z.string().optional(),
  partner_slug: z.string().optional(),
<<<<<<< HEAD
  password:     z.string().min(8, "Mínimo 8 caracteres").optional().or(z.literal("")),
});
type InviteValues = z.infer<typeof inviteSchema>;
=======
});

const clientSchema = z.object({
  client_id:    z.string().min(1, "Selecione o cliente"),
  email:        z.string().email("E-mail inválido"),
  full_name:    z.string().min(2, "Nome obrigatório"),
  specialty:    z.string().optional(),
  phone:        z.string().optional(),
  partner_slug: z.string().optional(),
});

type AgencyFormValues = z.infer<typeof agencySchema>;
type ClientFormValues = z.infer<typeof clientSchema>;
>>>>>>> maestria/main

const SPECIALTIES: { value: string; label: string }[] = [
  { value: "designer",     label: "Designer" },
  { value: "videomaker",   label: "Videomaker" },
  { value: "copywriter",   label: "Copywriter" },
  { value: "fotografo",    label: "Fotógrafo" },
  { value: "social_media", label: "Social Media" },
  { value: "outro",        label: "Outro" },
];

// ── Componente ────────────────────────────────────────────────────────────────

export function ContentParceirosPage() {
<<<<<<< HEAD
=======
  const organizationId = useOrganization();
  const [search,      setSearch]      = useState("");
  const [showInvite,  setShowInvite]  = useState(false);
  const [inviteType,  setInviteType]  = useState<"agency" | "client" | null>(null);
  const [editItem,    setEditItem]    = useState<PartnerUser | null>(null);
  const [lastInvite,  setLastInvite]  = useState<{
    slug: string; email_sent: boolean; temp_password?: string; login_key: string;
  } | null>(null);

  const { data: clients   = [] }           = useClients(organizationId);
  const { data: suppliers = [] }           = useSuppliers(organizationId);
  const activeSuppliers = (suppliers as any[]).filter(s => s.is_active !== false);

>>>>>>> maestria/main
  const {
    partners, loading, invite, update, deactivate, reactivate, isInviting,
  } = usePartnerUsers();

<<<<<<< HEAD
  const [search,    setSearch]    = useState("");
  const [showForm,  setShowForm]  = useState(false);
  const [editItem,  setEditItem]  = useState<PartnerUser | null>(null);
  const [lastInvite, setLastInvite] = useState<{
    slug: string; password?: string; login_key: string;
  } | null>(null);

  const form = useForm<InviteValues>({ resolver: zodResolver(inviteSchema) });

  const filtered = partners.filter(p =>
    !search.trim() ||
    p.full_name?.toLowerCase().includes(search.toLowerCase()) ||
    p.real_email.toLowerCase().includes(search.toLowerCase()),
  );

  const active   = filtered.filter(p => p.active);
  const inactive = filtered.filter(p => !p.active);

  async function handleInvite(values: InviteValues) {
=======
  const agencyForm = useForm<AgencyFormValues>({ resolver: zodResolver(agencySchema) });
  const clientForm = useForm<ClientFormValues>({ resolver: zodResolver(clientSchema) });

  // Pré-preenche e-mail e nome ao selecionar fornecedor
  const selectedSupplierId = agencyForm.watch("supplier_id");
  const selectedSupplier   = (activeSuppliers as any[]).find(s => s.id === selectedSupplierId);

  const filtered = partners.filter(p =>
    !search.trim() ||
    (p.full_name ?? "").toLowerCase().includes(search.toLowerCase()) ||
    p.real_email.toLowerCase().includes(search.toLowerCase()),
  );

  const agencyPartners = filtered.filter(p => p.partner_type === "agency");
  const clientPartners = filtered.filter(p => p.partner_type === "client");

  // ── Handlers ──────────────────────────────────────────────────────────────

  async function handleInviteAgency(values: AgencyFormValues) {
>>>>>>> maestria/main
    try {
      const result = await invite({
        email:        values.email,
        full_name:    values.full_name,
<<<<<<< HEAD
        specialty:    values.specialty as PartnerUser["specialty"],
        phone:        values.phone,
        partner_slug: values.partner_slug || undefined,
        password:     values.password || undefined,
      });
      setLastInvite({
        slug:     result.partner_slug,
        password: (result as Record<string, unknown>).generated_password as string | undefined,
        login_key: (result as Record<string, unknown>).login_key as string,
      });
      setShowForm(false);
      form.reset();
      toast.success("Parceiro convidado com sucesso");
=======
        partner_type: "agency",
        supplier_id:  values.supplier_id,
        specialty:    values.specialty as PartnerSpecialty,
        phone:        values.phone,
        partner_slug: values.partner_slug || undefined,
      });
      setShowInvite(false);
      setInviteType(null);
      agencyForm.reset();
      setLastInvite({
        slug:          result.partner_slug,
        email_sent:    result.email_sent,
        temp_password: result.temp_password,
        login_key:     result.login_key,
      });
      toast.success(result.email_sent ? "Convite enviado por e-mail!" : "Parceiro criado");
>>>>>>> maestria/main
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : "Falha ao convidar parceiro");
    }
  }

<<<<<<< HEAD
  async function handleUpdate(values: InviteValues) {
=======
  async function handleInviteClient(values: ClientFormValues) {
    try {
      const result = await invite({
        email:        values.email,
        full_name:    values.full_name,
        partner_type: "client",
        client_id:    values.client_id,
        specialty:    values.specialty as PartnerSpecialty,
        phone:        values.phone,
        partner_slug: values.partner_slug || undefined,
      });
      setShowInvite(false);
      setInviteType(null);
      clientForm.reset();
      setLastInvite({
        slug:          result.partner_slug,
        email_sent:    result.email_sent,
        temp_password: result.temp_password,
        login_key:     result.login_key,
      });
      toast.success(result.email_sent ? "Convite enviado por e-mail!" : "Parceiro criado");
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : "Falha ao convidar parceiro");
    }
  }

  function openEdit(partner: PartnerUser) {
    agencyForm.reset({
      email:     partner.real_email,
      full_name: partner.full_name ?? "",
      specialty: partner.specialty ?? "",
      phone:     partner.phone ?? "",
    });
    setEditItem(partner);
  }

  async function handleUpdate(values: AgencyFormValues) {
>>>>>>> maestria/main
    if (!editItem) return;
    try {
      await update({
        id:        editItem.id,
        full_name: values.full_name,
<<<<<<< HEAD
        specialty: values.specialty as PartnerUser["specialty"],
=======
        specialty: values.specialty as PartnerSpecialty,
>>>>>>> maestria/main
        phone:     values.phone,
      });
      setEditItem(null);
      toast.success("Parceiro atualizado");
    } catch {
      toast.error("Falha ao atualizar parceiro");
    }
  }

<<<<<<< HEAD
  function openEdit(partner: PartnerUser) {
    form.reset({
      email:     partner.real_email,
      full_name: partner.full_name ?? "",
      specialty: partner.specialty ?? "",
      phone:     partner.phone ?? "",
    });
    setEditItem(partner);
  }

  return (
    <div className="space-y-5">
=======
  // ── Render ────────────────────────────────────────────────────────────────

  return (
    <div className="space-y-5">

>>>>>>> maestria/main
      {/* Header */}
      <div className="flex items-center justify-between gap-3">
        <div>
          <h1 className="font-display text-2xl font-bold">Parceiros</h1>
          <p className="text-sm text-muted-foreground">
            Terceirizados com acesso ao Portal Parceiro em{" "}
            <span className="font-mono text-xs">parceiro.c8control.com.br</span>
          </p>
        </div>
<<<<<<< HEAD
        <Button onClick={() => { form.reset(); setShowForm(true); }}>
=======
        <Button onClick={() => { setShowInvite(true); setInviteType(null); }}>
>>>>>>> maestria/main
          <Plus className="h-4 w-4 mr-2" />Convidar Parceiro
        </Button>
      </div>

      {/* Busca */}
      <div className="relative max-w-[300px]">
        <Search className="absolute left-2.5 top-2.5 h-4 w-4 text-muted-foreground" />
        <Input
          placeholder="Buscar parceiros..."
          className="pl-8"
          value={search}
          onChange={e => setSearch(e.target.value)}
        />
      </div>

<<<<<<< HEAD
      {/* Lista */}
=======
      {/* Lista em abas */}
>>>>>>> maestria/main
      {loading ? (
        <p className="text-sm text-muted-foreground text-center py-10">Carregando...</p>
      ) : partners.length === 0 ? (
        <div className="text-center py-16 text-muted-foreground">
          <Users className="h-12 w-12 mx-auto mb-3 opacity-20" />
          <p className="font-medium">Nenhum parceiro cadastrado</p>
<<<<<<< HEAD
          <p className="text-sm mt-1">
            Convide designers, videomakers e outros profissionais para acessar o Portal Parceiro.
          </p>
          <Button variant="outline" className="mt-4" onClick={() => setShowForm(true)}>
            <Plus className="h-4 w-4 mr-2" />Convidar o primeiro parceiro
          </Button>
        </div>
      ) : (
        <div className="space-y-6">
          {/* Ativos */}
          {active.length > 0 && (
            <div>
              <p className="text-xs font-semibold text-muted-foreground uppercase tracking-widest mb-3">
                Ativos ({active.length})
              </p>
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
                {active.map(partner => (
                  <PartnerCard
                    key={partner.id}
                    partner={partner}
                    onEdit={openEdit}
                    onDeactivate={async id => {
                      await deactivate(id);
                      toast.success("Parceiro desativado");
                    }}
                    onReactivate={async id => {
                      await reactivate(id);
                      toast.success("Parceiro reativado");
                    }}
                    onCopySlug={slug => {
                      navigator.clipboard.writeText(slug);
                      toast.success("Slug copiado");
                    }}
                  />
                ))}
              </div>
            </div>
          )}

          {/* Inativos */}
          {inactive.length > 0 && (
            <div>
              <p className="text-xs font-semibold text-muted-foreground uppercase tracking-widest mb-3">
                Inativos ({inactive.length})
              </p>
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
                {inactive.map(partner => (
                  <PartnerCard
                    key={partner.id}
                    partner={partner}
                    onEdit={openEdit}
                    onDeactivate={async id => { await deactivate(id); }}
                    onReactivate={async id => {
                      await reactivate(id);
                      toast.success("Parceiro reativado");
                    }}
                    onCopySlug={slug => {
                      navigator.clipboard.writeText(slug);
                      toast.success("Slug copiado");
                    }}
                  />
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      {/* Dialog — convidar */}
      <Dialog open={showForm} onOpenChange={v => !v && setShowForm(false)}>
        <DialogContent className="max-w-md">
          <DialogHeader><DialogTitle>Convidar Parceiro</DialogTitle></DialogHeader>
          <Form {...form}>
            <form onSubmit={form.handleSubmit(handleInvite)} className="space-y-4">
              <FormField control={form.control} name="email" render={({ field }) => (
                <FormItem>
                  <FormLabel>E-mail *</FormLabel>
                  <FormControl><Input type="email" placeholder="designer@email.com" {...field} /></FormControl>
                  <FormMessage />
                </FormItem>
              )} />
              <FormField control={form.control} name="full_name" render={({ field }) => (
                <FormItem>
                  <FormLabel>Nome completo *</FormLabel>
                  <FormControl><Input placeholder="Ana Silva" {...field} /></FormControl>
                  <FormMessage />
                </FormItem>
              )} />
              <div className="grid grid-cols-2 gap-3">
                <FormField control={form.control} name="specialty" render={({ field }) => (
                  <FormItem>
                    <FormLabel>Especialidade</FormLabel>
                    <Select value={field.value ?? ""} onValueChange={v => field.onChange(v || undefined)}>
                      <FormControl><SelectTrigger><SelectValue placeholder="Selecione" /></SelectTrigger></FormControl>
                      <SelectContent>
                        <SelectItem value="">Não especificada</SelectItem>
=======
          <p className="text-sm mt-1">Convide fornecedores ou parceiros do cliente para acessar o Portal.</p>
          <Button variant="outline" className="mt-4" onClick={() => setShowInvite(true)}>
            <Plus className="h-4 w-4 mr-2" />Convidar primeiro parceiro
          </Button>
        </div>
      ) : (
        <Tabs defaultValue="agency">
          <TabsList>
            <TabsTrigger value="agency" className="gap-1.5">
              <Truck className="h-3.5 w-3.5" />
              Da Agência ({agencyPartners.length})
            </TabsTrigger>
            <TabsTrigger value="client" className="gap-1.5">
              <User className="h-3.5 w-3.5" />
              Do Cliente ({clientPartners.length})
            </TabsTrigger>
          </TabsList>

          {[
            { key: "agency", list: agencyPartners, label: "Parceiro da Agência" },
            { key: "client", list: clientPartners, label: "Parceiro do Cliente" },
          ].map(({ key, list, label }) => (
            <TabsContent key={key} value={key} className="mt-4">
              {list.length === 0 ? (
                <div className="text-center py-10 text-muted-foreground border border-dashed rounded-xl">
                  <p className="text-sm">Nenhum {label.toLowerCase()} cadastrado.</p>
                </div>
              ) : (
                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
                  {list.map(partner => (
                    <PartnerCard
                      key={partner.id}
                      partner={partner}
                      suppliers={activeSuppliers}
                      clients={clients}
                      onEdit={openEdit}
                      onDeactivate={async id => { await deactivate(id); toast.success("Desativado"); }}
                      onReactivate={async id => { await reactivate(id); toast.success("Reativado"); }}
                      onCopySlug={slug => { navigator.clipboard.writeText(slug); toast.success("Slug copiado"); }}
                    />
                  ))}
                </div>
              )}
            </TabsContent>
          ))}
        </Tabs>
      )}

      {/* ── Dialog: escolher tipo de convite ── */}
      <Dialog open={showInvite && !inviteType} onOpenChange={v => !v && setShowInvite(false)}>
        <DialogContent className="max-w-sm">
          <DialogHeader>
            <DialogTitle>Convidar Parceiro</DialogTitle>
          </DialogHeader>
          <p className="text-sm text-muted-foreground">Qual é a relação deste parceiro?</p>
          <div className="grid grid-cols-1 gap-3 pt-2">
            <button
              className="flex items-start gap-4 p-4 rounded-xl border-2 border-border/60 hover:border-primary/50 hover:bg-accent/20 transition-colors text-left"
              onClick={() => setInviteType("agency")}
            >
              <div className="h-10 w-10 rounded-lg bg-blue-100 dark:bg-blue-900/30 flex items-center justify-center shrink-0">
                <Truck className="h-5 w-5 text-blue-600 dark:text-blue-400" />
              </div>
              <div>
                <p className="font-semibold text-sm">Parceiro da Agência</p>
                <p className="text-xs text-muted-foreground mt-0.5">
                  Vinculado a um fornecedor cadastrado. Tem obrigações financeiras com a agência (contrato, pagamento).
                </p>
              </div>
            </button>

            <button
              className="flex items-start gap-4 p-4 rounded-xl border-2 border-border/60 hover:border-primary/50 hover:bg-accent/20 transition-colors text-left"
              onClick={() => setInviteType("client")}
            >
              <div className="h-10 w-10 rounded-lg bg-emerald-100 dark:bg-emerald-900/30 flex items-center justify-center shrink-0">
                <User className="h-5 w-5 text-emerald-600 dark:text-emerald-400" />
              </div>
              <div>
                <p className="font-semibold text-sm">Parceiro do Cliente</p>
                <p className="text-xs text-muted-foreground mt-0.5">
                  Contratado diretamente pelo cliente. Acesso restrito ao conteúdo daquele cliente.
                </p>
              </div>
            </button>
          </div>
          <Button variant="outline" className="w-full" onClick={() => setShowInvite(false)}>Cancelar</Button>
        </DialogContent>
      </Dialog>

      {/* ── Dialog: convidar parceiro da agência ── */}
      <Dialog open={inviteType === "agency"} onOpenChange={v => !v && setInviteType(null)}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Truck className="h-4 w-4 text-blue-600" />Parceiro da Agência
            </DialogTitle>
          </DialogHeader>
          <Form {...agencyForm}>
            <form onSubmit={agencyForm.handleSubmit(handleInviteAgency)} className="space-y-4">

              {/* Seletor de fornecedor */}
              <FormField control={agencyForm.control} name="supplier_id" render={({ field }) => (
                <FormItem>
                  <FormLabel>Fornecedor *</FormLabel>
                  <Select
                    value={field.value ?? "__none__"}
                    onValueChange={v => {
                      field.onChange(v === "__none__" ? "" : v);
                      // Pré-preenche e-mail e nome do fornecedor
                      const sup = (activeSuppliers as any[]).find(s => s.id === v);
                      if (sup) {
                        if (sup.email) agencyForm.setValue("email", sup.email);
                        if (sup.name)  agencyForm.setValue("full_name", sup.name);
                        if (sup.phone) agencyForm.setValue("phone", sup.phone ?? "");
                      }
                    }}
                  >
                    <FormControl>
                      <SelectTrigger><SelectValue placeholder="Selecione o fornecedor" /></SelectTrigger>
                    </FormControl>
                    <SelectContent>
                      <SelectItem value="__none__">Selecione...</SelectItem>
                      {(activeSuppliers as any[]).map(s => (
                        <SelectItem key={s.id} value={s.id}>
                          {s.name}
                          {s.service_category && <span className="text-muted-foreground ml-1">· {s.service_category}</span>}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                  {activeSuppliers.length === 0 && (
                    <p className="text-xs text-amber-600">Nenhum fornecedor ativo. Cadastre primeiro em Fornecedores.</p>
                  )}
                  <FormMessage />
                </FormItem>
              )} />

              {/* E-mail (pré-preenchido, editável) */}
              <FormField control={agencyForm.control} name="email" render={({ field }) => (
                <FormItem>
                  <FormLabel>E-mail *</FormLabel>
                  <FormControl><Input type="email" placeholder="email@fornecedor.com" {...field} /></FormControl>
                  <FormMessage />
                </FormItem>
              )} />

              {/* Nome (pré-preenchido, editável) */}
              <FormField control={agencyForm.control} name="full_name" render={({ field }) => (
                <FormItem>
                  <FormLabel>Nome completo *</FormLabel>
                  <FormControl><Input placeholder="Nome do profissional" {...field} /></FormControl>
                  <FormMessage />
                </FormItem>
              )} />

              <div className="grid grid-cols-2 gap-3">
                <FormField control={agencyForm.control} name="specialty" render={({ field }) => (
                  <FormItem>
                    <FormLabel>Especialidade</FormLabel>
                    <Select value={field.value ?? "__none__"} onValueChange={v => field.onChange(v === "__none__" ? "" : v)}>
                      <FormControl><SelectTrigger><SelectValue placeholder="Selecione" /></SelectTrigger></FormControl>
                      <SelectContent>
                        <SelectItem value="__none__">Não especificada</SelectItem>
>>>>>>> maestria/main
                        {SPECIALTIES.map(s => <SelectItem key={s.value} value={s.value}>{s.label}</SelectItem>)}
                      </SelectContent>
                    </Select>
                  </FormItem>
                )} />
<<<<<<< HEAD
                <FormField control={form.control} name="phone" render={({ field }) => (
=======
                <FormField control={agencyForm.control} name="phone" render={({ field }) => (
>>>>>>> maestria/main
                  <FormItem>
                    <FormLabel>Telefone</FormLabel>
                    <FormControl><Input placeholder="(11) 99999-9999" {...field} value={field.value ?? ""} /></FormControl>
                  </FormItem>
                )} />
              </div>
<<<<<<< HEAD
              <FormField control={form.control} name="partner_slug" render={({ field }) => (
                <FormItem>
                  <FormLabel>Slug do parceiro</FormLabel>
                  <FormControl>
                    <Input placeholder="gerado automaticamente pelo nome" {...field} value={field.value ?? ""} />
                  </FormControl>
                  <p className="text-xs text-muted-foreground">
                    Identificador único. Usado no login: email::slug
                  </p>
                </FormItem>
              )} />
              <FormField control={form.control} name="password" render={({ field }) => (
                <FormItem>
                  <FormLabel>Senha inicial</FormLabel>
                  <FormControl>
                    <Input type="password" placeholder="Deixe vazio para gerar automaticamente" {...field} value={field.value ?? ""} />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )} />
              <div className="flex justify-end gap-2">
                <Button type="button" variant="outline" onClick={() => setShowForm(false)}>Cancelar</Button>
                <Button type="submit" disabled={isInviting}>
                  {isInviting && <Loader2 className="h-4 w-4 mr-2 animate-spin" />}
                  Convidar
=======

              <FormField control={agencyForm.control} name="partner_slug" render={({ field }) => (
                <FormItem>
                  <FormLabel>Slug do parceiro</FormLabel>
                  <FormControl><Input placeholder="gerado automaticamente" {...field} value={field.value ?? ""} /></FormControl>
                  <p className="text-xs text-muted-foreground">Login: email::slug</p>
                </FormItem>
              )} />

              <div className="flex items-start gap-2 p-3 rounded-lg bg-blue-50 dark:bg-blue-900/20 border border-blue-200 dark:border-blue-800/40">
                <Mail className="h-4 w-4 text-blue-600 shrink-0 mt-0.5" />
                <p className="text-xs text-blue-700 dark:text-blue-300">
                  Um e-mail será enviado com senha provisória válida por <strong>72 horas</strong> e link de primeiro acesso.
                </p>
              </div>

              <div className="flex justify-end gap-2">
                <Button type="button" variant="outline" onClick={() => setInviteType(null)}>Voltar</Button>
                <Button type="submit" disabled={isInviting}>
                  {isInviting && <Loader2 className="h-4 w-4 mr-2 animate-spin" />}
                  Enviar Convite
>>>>>>> maestria/main
                </Button>
              </div>
            </form>
          </Form>
        </DialogContent>
      </Dialog>

<<<<<<< HEAD
      {/* Dialog — editar */}
      <Dialog open={!!editItem} onOpenChange={v => !v && setEditItem(null)}>
        <DialogContent className="max-w-md">
          <DialogHeader><DialogTitle>Editar Parceiro</DialogTitle></DialogHeader>
          <Form {...form}>
            <form onSubmit={form.handleSubmit(handleUpdate)} className="space-y-4">
              <FormField control={form.control} name="full_name" render={({ field }) => (
                <FormItem>
                  <FormLabel>Nome completo *</FormLabel>
                  <FormControl><Input {...field} /></FormControl>
                  <FormMessage />
                </FormItem>
              )} />
              <div className="grid grid-cols-2 gap-3">
                <FormField control={form.control} name="specialty" render={({ field }) => (
                  <FormItem>
                    <FormLabel>Especialidade</FormLabel>
                    <Select value={field.value ?? ""} onValueChange={v => field.onChange(v || undefined)}>
                      <FormControl><SelectTrigger><SelectValue placeholder="Selecione" /></SelectTrigger></FormControl>
                      <SelectContent>
                        <SelectItem value="">Não especificada</SelectItem>
=======
      {/* ── Dialog: convidar parceiro do cliente ── */}
      <Dialog open={inviteType === "client"} onOpenChange={v => !v && setInviteType(null)}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <User className="h-4 w-4 text-emerald-600" />Parceiro do Cliente
            </DialogTitle>
          </DialogHeader>
          <Form {...clientForm}>
            <form onSubmit={clientForm.handleSubmit(handleInviteClient)} className="space-y-4">

              {/* Seletor de cliente */}
              <FormField control={clientForm.control} name="client_id" render={({ field }) => (
                <FormItem>
                  <FormLabel>Cliente *</FormLabel>
                  <Select value={field.value ?? "__none__"} onValueChange={v => field.onChange(v === "__none__" ? "" : v)}>
                    <FormControl>
                      <SelectTrigger><SelectValue placeholder="Selecione o cliente" /></SelectTrigger>
                    </FormControl>
                    <SelectContent>
                      <SelectItem value="__none__">Selecione...</SelectItem>
                      {clients.map(c => (
                        <SelectItem key={c.id} value={c.id}>{c.company || c.name}</SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                  <p className="text-xs text-muted-foreground">O parceiro só terá acesso ao conteúdo deste cliente.</p>
                  <FormMessage />
                </FormItem>
              )} />

              <FormField control={clientForm.control} name="email" render={({ field }) => (
                <FormItem>
                  <FormLabel>E-mail *</FormLabel>
                  <FormControl><Input type="email" placeholder="email@parceiro.com" {...field} /></FormControl>
                  <FormMessage />
                </FormItem>
              )} />

              <FormField control={clientForm.control} name="full_name" render={({ field }) => (
                <FormItem>
                  <FormLabel>Nome completo *</FormLabel>
                  <FormControl><Input placeholder="Nome do profissional" {...field} /></FormControl>
                  <FormMessage />
                </FormItem>
              )} />

              <div className="grid grid-cols-2 gap-3">
                <FormField control={clientForm.control} name="specialty" render={({ field }) => (
                  <FormItem>
                    <FormLabel>Especialidade</FormLabel>
                    <Select value={field.value ?? "__none__"} onValueChange={v => field.onChange(v === "__none__" ? "" : v)}>
                      <FormControl><SelectTrigger><SelectValue placeholder="Selecione" /></SelectTrigger></FormControl>
                      <SelectContent>
                        <SelectItem value="__none__">Não especificada</SelectItem>
>>>>>>> maestria/main
                        {SPECIALTIES.map(s => <SelectItem key={s.value} value={s.value}>{s.label}</SelectItem>)}
                      </SelectContent>
                    </Select>
                  </FormItem>
                )} />
<<<<<<< HEAD
                <FormField control={form.control} name="phone" render={({ field }) => (
                  <FormItem>
                    <FormLabel>Telefone</FormLabel>
                    <FormControl><Input {...field} value={field.value ?? ""} /></FormControl>
                  </FormItem>
                )} />
              </div>
=======
                <FormField control={clientForm.control} name="phone" render={({ field }) => (
                  <FormItem>
                    <FormLabel>Telefone</FormLabel>
                    <FormControl><Input placeholder="(11) 99999-9999" {...field} value={field.value ?? ""} /></FormControl>
                  </FormItem>
                )} />
              </div>

              <div className="flex items-start gap-2 p-3 rounded-lg bg-emerald-50 dark:bg-emerald-900/20 border border-emerald-200 dark:border-emerald-800/40">
                <Mail className="h-4 w-4 text-emerald-600 shrink-0 mt-0.5" />
                <p className="text-xs text-emerald-700 dark:text-emerald-300">
                  Convite enviado por e-mail com senha provisória válida por <strong>72 horas</strong>.
                </p>
              </div>

              <div className="flex justify-end gap-2">
                <Button type="button" variant="outline" onClick={() => setInviteType(null)}>Voltar</Button>
                <Button type="submit" disabled={isInviting}>
                  {isInviting && <Loader2 className="h-4 w-4 mr-2 animate-spin" />}
                  Enviar Convite
                </Button>
              </div>
            </form>
          </Form>
        </DialogContent>
      </Dialog>

      {/* ── Dialog: editar ── */}
      <Dialog open={!!editItem} onOpenChange={v => !v && setEditItem(null)}>
        <DialogContent className="max-w-md">
          <DialogHeader><DialogTitle>Editar Parceiro</DialogTitle></DialogHeader>
          <Form {...agencyForm}>
            <form onSubmit={agencyForm.handleSubmit(handleUpdate)} className="space-y-4">
              <FormField control={agencyForm.control} name="full_name" render={({ field }) => (
                <FormItem><FormLabel>Nome *</FormLabel><FormControl><Input {...field} /></FormControl><FormMessage /></FormItem>
              )} />
              <div className="grid grid-cols-2 gap-3">
                <FormField control={agencyForm.control} name="specialty" render={({ field }) => (
                  <FormItem>
                    <FormLabel>Especialidade</FormLabel>
                    <Select value={field.value ?? "__none__"} onValueChange={v => field.onChange(v === "__none__" ? "" : v)}>
                      <FormControl><SelectTrigger><SelectValue /></SelectTrigger></FormControl>
                      <SelectContent>
                        <SelectItem value="__none__">Não especificada</SelectItem>
                        {SPECIALTIES.map(s => <SelectItem key={s.value} value={s.value}>{s.label}</SelectItem>)}
                      </SelectContent>
                    </Select>
                  </FormItem>
                )} />
                <FormField control={agencyForm.control} name="phone" render={({ field }) => (
                  <FormItem><FormLabel>Telefone</FormLabel><FormControl><Input {...field} value={field.value ?? ""} /></FormControl></FormItem>
                )} />
              </div>
>>>>>>> maestria/main
              <div className="flex justify-end gap-2">
                <Button type="button" variant="outline" onClick={() => setEditItem(null)}>Cancelar</Button>
                <Button type="submit">Salvar</Button>
              </div>
            </form>
          </Form>
        </DialogContent>
      </Dialog>

<<<<<<< HEAD
      {/* Dialog — credenciais geradas */}
      {lastInvite && (
        <Dialog open onOpenChange={() => setLastInvite(null)}>
          <DialogContent className="max-w-md">
            <DialogHeader><DialogTitle>Parceiro criado!</DialogTitle></DialogHeader>
            <div className="space-y-3 text-sm">
              <p className="text-muted-foreground">Compartilhe estas credenciais com o parceiro:</p>
              <div className="bg-muted rounded-lg p-3 space-y-2 font-mono text-xs">
                <div><span className="text-muted-foreground">URL: </span>parceiro.c8control.com.br/{lastInvite.slug}</div>
                <div><span className="text-muted-foreground">Slug: </span>{lastInvite.slug}</div>
                <div><span className="text-muted-foreground">Login key: </span>{lastInvite.login_key}</div>
                {lastInvite.password && (
                  <div className="text-amber-600">
                    <span className="text-muted-foreground">Senha: </span>{lastInvite.password}
                    <span className="ml-2 text-[10px] font-sans text-amber-500">(anote agora — não será exibida novamente)</span>
                  </div>
                )}
              </div>
              <Button
                variant="outline"
                size="sm"
                className="w-full"
                onClick={() => {
                  const text = `Portal Parceiro: parceiro.c8control.com.br/${lastInvite.slug}\nLogin: ${lastInvite.login_key}${lastInvite.password ? `\nSenha: ${lastInvite.password}` : ""}`;
                  navigator.clipboard.writeText(text);
                  toast.success("Credenciais copiadas");
                }}
              >
=======
      {/* ── Dialog: credenciais geradas ── */}
      {lastInvite && (
        <Dialog open onOpenChange={() => setLastInvite(null)}>
          <DialogContent className="max-w-md">
            <DialogHeader>
              <DialogTitle className="flex items-center gap-2">
                {lastInvite.email_sent
                  ? <><CheckCircle2 className="h-5 w-5 text-emerald-500" />Convite enviado!</>
                  : <>Parceiro criado</>
                }
              </DialogTitle>
            </DialogHeader>
            <div className="space-y-3 text-sm">
              {lastInvite.email_sent ? (
                <p className="text-muted-foreground">
                  Um e-mail com senha provisória e link de acesso foi enviado.
                  O convite é válido por <strong>72 horas</strong>.
                </p>
              ) : (
                <p className="text-amber-600">
                  E-mail não enviado (RESEND_API_KEY não configurado). Compartilhe as credenciais manualmente:
                </p>
              )}
              <div className="bg-muted rounded-lg p-3 space-y-2 font-mono text-xs">
                <div><span className="text-muted-foreground">URL: </span>parceiro.c8control.com.br/{lastInvite.slug}</div>
                <div><span className="text-muted-foreground">Login: </span>{lastInvite.login_key}</div>
                {lastInvite.temp_password && (
                  <div className="text-amber-600">
                    <span className="text-muted-foreground font-sans">Senha: </span>{lastInvite.temp_password}
                    <span className="ml-2 text-[10px] font-sans text-amber-500">(anote agora)</span>
                  </div>
                )}
              </div>
              <Button variant="outline" size="sm" className="w-full" onClick={() => {
                const text = `Portal Parceiro: parceiro.c8control.com.br/${lastInvite.slug}\nLogin: ${lastInvite.login_key}${lastInvite.temp_password ? `\nSenha provisória: ${lastInvite.temp_password}` : ""}`;
                navigator.clipboard.writeText(text);
                toast.success("Copiado!");
              }}>
>>>>>>> maestria/main
                <Copy className="h-3.5 w-3.5 mr-2" />Copiar credenciais
              </Button>
            </div>
          </DialogContent>
        </Dialog>
      )}
<<<<<<< HEAD
=======

>>>>>>> maestria/main
    </div>
  );
}

// ── PartnerCard ───────────────────────────────────────────────────────────────

function PartnerCard({
<<<<<<< HEAD
  partner, onEdit, onDeactivate, onReactivate, onCopySlug,
}: {
  partner:      PartnerUser;
=======
  partner, suppliers, clients, onEdit, onDeactivate, onReactivate, onCopySlug,
}: {
  partner:      PartnerUser;
  suppliers:    any[];
  clients:      any[];
>>>>>>> maestria/main
  onEdit:       (p: PartnerUser) => void;
  onDeactivate: (id: string) => void;
  onReactivate: (id: string) => void;
  onCopySlug:   (slug: string) => void;
}) {
<<<<<<< HEAD
  const specialtyLabel = {
    designer:     "Designer",
    videomaker:   "Videomaker",
    copywriter:   "Copywriter",
    fotografo:    "Fotógrafo",
    social_media: "Social Media",
    outro:        "Outro",
  }[partner.specialty ?? ""] ?? null;

  return (
    <Card className={cn("border-border/60", !partner.active && "opacity-60")}>
      <CardContent className="p-4">
        <div className="flex items-start justify-between gap-2">
          <div className="flex-1 min-w-0">
            <div className="flex items-center gap-2 mb-1">
              {!partner.active && (
                <Badge variant="outline" className="text-xs border-0 bg-gray-100 text-gray-500">Inativo</Badge>
              )}
              {specialtyLabel && (
                <Badge variant="secondary" className="text-xs">{specialtyLabel}</Badge>
=======
  const supplier = suppliers.find((s: any) => s.id === partner.supplier_id);
  const client   = clients.find((c: any) => c.id === partner.client_id);

  const specialtyLabel: Record<string, string> = {
    designer: "Designer", videomaker: "Videomaker", copywriter: "Copywriter",
    fotografo: "Fotógrafo", social_media: "Social Media", outro: "Outro",
  };

  return (
    <Card className={cn("border-border/60", !partner.active && "opacity-60")}>
      <CardContent className="p-4 space-y-2">
        <div className="flex items-start justify-between gap-2">
          <div className="flex-1 min-w-0 space-y-1">
            <div className="flex items-center gap-2 flex-wrap">
              {!partner.active && (
                <Badge variant="outline" className="text-xs border-0 bg-gray-100 text-gray-500">Inativo</Badge>
              )}
              {partner.specialty && (
                <Badge variant="secondary" className="text-xs">
                  {specialtyLabel[partner.specialty] ?? partner.specialty}
                </Badge>
>>>>>>> maestria/main
              )}
            </div>
            <p className="font-medium text-sm truncate">{partner.full_name ?? "(sem nome)"}</p>
            <p className="text-xs text-muted-foreground truncate">{partner.real_email}</p>
<<<<<<< HEAD
            <button
              className="text-[11px] text-muted-foreground/70 hover:text-foreground flex items-center gap-1 mt-1"
              onClick={() => onCopySlug(partner.partner_slug)}
              title="Copiar slug"
            >
              <Copy className="h-2.5 w-2.5" />
              {partner.partner_slug}
            </button>
          </div>
=======

            {/* Vínculo: fornecedor ou cliente */}
            {supplier && (
              <p className="text-xs text-blue-600 dark:text-blue-400 flex items-center gap-1 truncate">
                <Truck className="h-3 w-3 shrink-0" />{supplier.name}
              </p>
            )}
            {client && (
              <p className="text-xs text-emerald-600 dark:text-emerald-400 flex items-center gap-1 truncate">
                <User className="h-3 w-3 shrink-0" />{client.company || client.name}
              </p>
            )}

            <button
              className="text-[11px] text-muted-foreground/70 hover:text-foreground flex items-center gap-1"
              onClick={() => onCopySlug(partner.partner_slug)}
              title="Copiar slug"
            >
              <Copy className="h-2.5 w-2.5" />{partner.partner_slug}
            </button>
          </div>

>>>>>>> maestria/main
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="ghost" size="icon" className="h-7 w-7 shrink-0">
                <MoreVertical className="h-3.5 w-3.5" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              <DropdownMenuItem onClick={() => onEdit(partner)}>
                <Pencil className="h-3.5 w-3.5 mr-2" />Editar
              </DropdownMenuItem>
              <DropdownMenuItem onClick={() => onCopySlug(partner.partner_slug)}>
                <Copy className="h-3.5 w-3.5 mr-2" />Copiar slug
              </DropdownMenuItem>
              {partner.active ? (
<<<<<<< HEAD
                <DropdownMenuItem
                  className="text-destructive"
                  onClick={() => onDeactivate(partner.id)}
                >
=======
                <DropdownMenuItem className="text-destructive" onClick={() => onDeactivate(partner.id)}>
>>>>>>> maestria/main
                  <UserX className="h-3.5 w-3.5 mr-2" />Desativar
                </DropdownMenuItem>
              ) : (
                <DropdownMenuItem onClick={() => onReactivate(partner.id)}>
                  <UserCheck className="h-3.5 w-3.5 mr-2" />Reativar
                </DropdownMenuItem>
              )}
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
<<<<<<< HEAD
        {partner.last_seen_at && (
          <p className="text-[10px] text-muted-foreground/60 mt-2">
=======

        {partner.last_seen_at && (
          <p className="text-[10px] text-muted-foreground/60">
>>>>>>> maestria/main
            Último acesso: {format(parseISO(partner.last_seen_at), "dd/MM/yy HH:mm", { locale: ptBR })}
          </p>
        )}
      </CardContent>
    </Card>
  );
}
