// ConditionNode � ramifica��o condicional (verde). Source handles yes / no.
import { GitBranch } from "lucide-react";
import { type NodeProps } from "@xyflow/react";
import type { NodeData } from "../flowTypes";
import { NodeShell, preview } from "./_shared";

export function ConditionNode(props: NodeProps) {
  const data = props.data as NodeData;
  const opLabel: Record<string, string> = {
    contains: "cont�m", eq: "=", ne: "?", starts_with: "come�a com", regex: "regex",
  };
  return (
    <NodeShell
      color="condition"
      icon={<GitBranch className="h-3 w-3" />}
      label="Condi��o"
      selected={props.selected} nodeId={props.id}
      sourceHandles={[{ id: "yes", label: "Sim" }, { id: "no", label: "N�o" }]}
    >
      <p className="leading-snug">
        <span className="text-foreground/90">{preview(data.variable, 14) || "�"}</span>{" "}
        <span className="text-muted-foreground/70">{opLabel[data.operator ?? "contains"] ?? data.operator}</span>{" "}
        <span className="text-foreground/90">{preview(data.value, 14)}</span>
      </p>
    </NodeShell>
  );
}
