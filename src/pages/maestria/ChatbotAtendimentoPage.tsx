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
