/**
 * useMetaReviewOrg
 *
 * Retorna o organization_id no contexto das páginas de Meta App Review,
 * que rodam dentro do AppLayout do admin (AuthContext).
 */

import { useAuth } from "@/contexts/AuthContext";

export function useMetaReviewOrg(): string | undefined {
  const { organizationId } = useAuth();
  return organizationId ?? undefined;
}
