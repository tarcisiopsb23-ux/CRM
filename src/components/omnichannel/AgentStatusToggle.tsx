import { ChevronDown } from "lucide-react";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { AttendanceStatus } from "@/hooks/useAgentAttendance";
import { cn } from "@/lib/utils";

const STATUS_CONFIG: Record<AttendanceStatus, { label: string; dotClass: string }> = {
  online:  { label: "Online",  dotClass: "bg-emerald-500" },
  offline: { label: "Offline", dotClass: "bg-slate-500" },
};

const ALL_STATUSES: AttendanceStatus[] = ["online", "offline"];

interface AgentStatusToggleProps {
  status: AttendanceStatus;
  onStatusChange: (s: AttendanceStatus) => Promise<void>;
}

export function AgentStatusToggle({ status, onStatusChange }: AgentStatusToggleProps) {
  const current = STATUS_CONFIG[status] ?? STATUS_CONFIG.offline;

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button className="flex items-center gap-1.5 rounded-md px-2 py-1 text-xs text-muted-foreground hover:bg-secondary/50 transition-colors outline-none">
          <span className={cn("h-2 w-2 rounded-full shrink-0", current.dotClass)} />
          <span>{current.label}</span>
          <ChevronDown className="h-3 w-3 opacity-60" />
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="w-32">
        {ALL_STATUSES.map((s) => {
          const cfg = STATUS_CONFIG[s];
          return (
            <DropdownMenuItem
              key={s}
              className="flex items-center gap-2 cursor-pointer"
              onClick={() => onStatusChange(s)}
            >
              <span className={cn("h-2 w-2 rounded-full shrink-0", cfg.dotClass)} />
              <span className="text-xs">{cfg.label}</span>
            </DropdownMenuItem>
          );
        })}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
