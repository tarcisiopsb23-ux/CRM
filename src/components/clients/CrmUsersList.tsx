import { useState } from "react";
import { Loader2, KeyRound, Mail } from "lucide-react";
import { toast } from "sonner";
import { format, parseISO } from "date-fns";
import { ptBR } from "date-fns/locale";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import {
  Dialog, DialogContent, DialogHeader, DialogTitle,
  DialogFooter, DialogDescription,
} from "@/components/ui/dialog";
import { useCrmClientUsers } from "@/hooks/useCrmClientUsers";
import { supabase } from "@/lib/supabase";
import { fnErrorMessage } from "@/lib/fnError";

interface CrmUsersListProps {
  clientId: string;
  organizationId: string;
  maxUsers: number;
}

export function CrmUsersList({ clientId, organizationId, maxUsers }: CrmUsersListProps) {
  const { data: users, isLoading, activeCount, inviteUser, removeUser } = useCrmClientUsers(clientId, organizationId);

  const [inviteOpen, setInviteOpen] = useState(false);
  const [inviteEmail, setInviteEmail] = useState("");
  const [inviteName, setInviteName] = useState("");
  const [isInviting, setIsInviting] = useState(false);

  const [removeTarget, setRemoveTarget] = useState<{ email?: string; userId?: string; name: string | null } | null>(null);
  const [isRemoving, setIsRemoving] = useState(false);

  // Per-user action loading state: { [userId]: "reset" | "invite" | null }
  const [userActionLoading, setUserActionLoading] = useState<Record<string, string>>({});

  const limitReached = activeCount >= maxUsers;

  const handleResetPassword = async (authUserIdOrEmail: string, name: string | null) => {
    setUserActionLoading(s => ({ ...s, [authUserIdOrEmail]: "reset" }));
    try {
      // If the identifier looks like an email, pass it as email+tenant_id
      const isEmail = authUserIdOrEmail.includes('@');
      const body = isEmail
        ? { email: authUserIdOrEmail, tenant_id: clientId }
        : { user_id: authUserIdOrEmail };
      const { data: result, error } = await supabase.functions.invoke("c8-reset-password", { body });
      if (error) throw new Error(error.message);
      if (result?.error) throw new Error(result.error);
      if (result?.warning) toast.warning(result.warning);
      if (result?.temp_password) {
        toast.success(`Senha temporária para ${name ?? authUserIdOrEmail}: ${result.temp_password}`, { duration: 15000 });
      } else {
        toast.success(`Nova senha temporária enviada para ${name ?? "usuário"}.`);
      }
    } catch (e: any) {
      toast.error(await fnErrorMessage(e, "Erro ao resetar senha."));
    } finally {
      setUserActionLoading(s => ({ ...s, [authUserIdOrEmail]: "" }));
    }
  };

  const handleResendInvite = async (authUserIdOrEmail: string, name: string | null) => {
    setUserActionLoading(s => ({ ...s, [authUserIdOrEmail]: "invite" }));
    try {
      const isEmail = authUserIdOrEmail.includes('@');
      const body = isEmail
        ? { email: authUserIdOrEmail, tenant_id: clientId, resend_invite: true }
        : { user_id: authUserIdOrEmail, resend_invite: true };
      const { data: result, error } = await supabase.functions.invoke("c8-reset-password", { body });
      if (error) throw new Error(error.message);
      if (result?.error) throw new Error(result.error);
      if (result?.warning) toast.warning(result.warning);
      if (result?.temp_password) {
        toast.success(`Convite reenviado para ${name ?? "usuário"}. Senha: ${result.temp_password}`, { duration: 15000 });
      } else {
        toast.success(`Convite reenviado para ${name ?? "usuário"} (válido 72h).`);
      }
    } catch (e: any) {
      toast.error(await fnErrorMessage(e, "Erro ao reenviar convite."));
    } finally {
      setUserActionLoading(s => ({ ...s, [authUserIdOrEmail]: "" }));
    }
  };

  const handleInvite = async () => {
    if (!inviteEmail.trim()) { toast.error("Informe o e-mail."); return; }
    setIsInviting(true);
    try {
      const result = await inviteUser.mutateAsync({ email: inviteEmail.trim(), name: inviteName.trim() || undefined });
      if (result?.email_sent) {
        toast.success(`Convite enviado para ${inviteEmail.trim()}! O usuário receberá a senha por e-mail.`);
      } else if (result?.temp_password) {
        // E-mail não enviado (Resend não configurado) — exibe a senha no toast
        toast.success(`Usuário criado! Senha temporária: ${result.temp_password}`, { duration: 15000,
          description: result?.warning ?? "Configure RESEND_API_KEY para envio automático por e-mail." });
      } else {
        toast.success("Usuário convidado com sucesso!");
      }
      setInviteOpen(false);
      setInviteEmail("");
      setInviteName("");
    } catch (err: any) {
      toast.error(err?.message ?? "Erro ao convidar usuário.");
    } finally {
      setIsInviting(false);
    }
  };

  const handleRemove = async () => {
    if (!removeTarget) return;
    setIsRemoving(true);
    try {
      await removeUser.mutateAsync({ email: removeTarget.email, c8UserId: removeTarget.userId });
      toast.success("Usuário removido.");
      setRemoveTarget(null);
    } catch (err: any) {
      toast.error(err?.message ?? "Erro ao remover usuário.");
    } finally {
      setIsRemoving(false);
    }
  };

  return (
    <>
      <Card>
        <CardHeader>
          <div className="flex items-center justify-between">
            <CardTitle className="text-base">Usuários do CRM</CardTitle>
            <div
              title={limitReached ? `Limite de ${maxUsers} usuários atingido` : undefined}
            >
              <Button
                size="sm"
                onClick={() => setInviteOpen(true)}
                disabled={limitReached}
              >
                Convidar Usuário
              </Button>
            </div>
          </div>
          <p className="text-sm text-muted-foreground">
            {activeCount} de {maxUsers} usuários cadastrados
          </p>
        </CardHeader>
        <CardContent className="p-0">
          {isLoading ? (
            <div className="flex items-center gap-2 p-4 text-muted-foreground">
              <Loader2 className="h-4 w-4 animate-spin" /> Carregando usuários...
            </div>
          ) : !users || users.length === 0 ? (
            <p className="text-sm text-muted-foreground p-4 text-center">
              Nenhum usuário cadastrado.
            </p>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Nome</TableHead>
                  <TableHead>E-mail</TableHead>
                  <TableHead>Último acesso</TableHead>
                  <TableHead className="text-right">Ações</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {users.map(user => (
                  <TableRow key={user.id}>
                    <TableCell className="font-medium">{user.name ?? user.full_name ?? user.email_fallback?.split('@')[0] ?? "—"}</TableCell>
                    <TableCell>{user.email || "—"}</TableCell>
                    <TableCell>
                      {user.last_access_at
                        ? format(parseISO(user.last_access_at), "dd/MM/yyyy HH:mm", { locale: ptBR })
                        : "—"}
                    </TableCell>
                    <TableCell className="text-right">
                      <div className="flex items-center justify-end gap-1">
                        {/* Reset Senha — disponível para qualquer usuário com auth_user_id ou email */}
                        {!user.is_support && (user.auth_user_id ?? user.user_id ?? user.email_fallback) && (
                          <Button
                            size="sm"
                            variant="outline"
                            className="text-violet-700 border-violet-200 hover:bg-violet-50 h-7 text-xs px-2"
                            disabled={userActionLoading[user.auth_user_id ?? user.user_id ?? user.email_fallback ?? ""] === "reset"}
                            onClick={() => handleResetPassword(user.auth_user_id ?? user.user_id ?? user.email_fallback!, user.name)}
                            title="Gerar nova senha temporária para este usuário"
                          >
                            {userActionLoading[user.auth_user_id ?? user.user_id ?? user.email_fallback ?? ""] === "reset"
                              ? <Loader2 className="h-3 w-3 animate-spin" />
                              : <KeyRound className="h-3 w-3 mr-1" />
                            }
                            Reset Senha
                          </Button>
                        )}
                        {/* Reenviar Convite — quando invite_pending, ou sem qualquer ID mas tem email, ou tem ID mas nunca logou */}
                        {(() => {
                          const hasNoAuthId = (user.auth_user_id === null || user.auth_user_id === undefined) && (user.user_id === null || user.user_id === undefined);
                          const emailOnlyUser = hasNoAuthId && !!user.email_fallback;
                          const hasAuthId = !!(user.auth_user_id ?? user.user_id);
                          const neverLoggedIn = hasAuthId && (user.invite_pending === true || user.last_access_at === null);
                          return !user.is_support && (user.invite_pending === true || emailOnlyUser || neverLoggedIn);
                        })() && (
                          <Button
                            size="sm"
                            variant="outline"
                            className="text-violet-700 border-violet-200 hover:bg-violet-50 h-7 text-xs px-2"
                            disabled={userActionLoading[user.auth_user_id ?? user.user_id ?? user.email_fallback ?? ""] === "invite"}
                            onClick={() => handleResendInvite(user.auth_user_id ?? user.user_id ?? user.email_fallback!, user.name)}
                            title="Reenviar convite com nova senha temporária (72h)"
                          >
                            {userActionLoading[user.auth_user_id ?? user.user_id ?? user.email_fallback ?? ""] === "invite"
                              ? <Loader2 className="h-3 w-3 animate-spin" />
                              : <Mail className="h-3 w-3 mr-1" />
                            }
                            Reenviar Convite
                          </Button>
                        )}
                        {user.email && !user.is_support && (
                          <Button
                            size="sm"
                            variant="outline"
                            className="text-red-600 border-red-200 hover:bg-red-50 h-7 text-xs px-2"
                            onClick={() => setRemoveTarget({ email: user.email, userId: user.user_id, name: user.name })}
                          >
                            Remover
                          </Button>
                        )}
                      </div>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>

      {/* Dialog convidar */}
      <Dialog open={inviteOpen} onOpenChange={setInviteOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Convidar Usuário</DialogTitle>
            <DialogDescription>
              Preencha os dados do novo usuário do CRM.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4 py-2">
            <div className="space-y-1">
              <Label>E-mail *</Label>
              <Input
                type="email"
                value={inviteEmail}
                onChange={e => setInviteEmail(e.target.value)}
                placeholder="usuario@exemplo.com"
              />
            </div>
            <div className="space-y-1">
              <Label>Nome</Label>
              <Input
                value={inviteName}
                onChange={e => setInviteName(e.target.value)}
                placeholder="Nome do usuário"
              />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setInviteOpen(false)}>Cancelar</Button>
            <Button onClick={handleInvite} disabled={isInviting}>
              {isInviting ? <Loader2 className="h-4 w-4 animate-spin mr-2" /> : null}
              Convidar
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Dialog remover */}
      <Dialog open={!!removeTarget} onOpenChange={o => { if (!o) setRemoveTarget(null); }}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Remover Usuário</DialogTitle>
            <DialogDescription>
              Tem certeza que deseja remover{" "}
              <strong>{removeTarget?.name ?? removeTarget?.email}</strong>? O acesso será revogado imediatamente.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={() => setRemoveTarget(null)}>Cancelar</Button>
            <Button
              variant="destructive"
              onClick={handleRemove}
              disabled={isRemoving}
            >
              {isRemoving ? <Loader2 className="h-4 w-4 animate-spin mr-2" /> : null}
              Remover
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
