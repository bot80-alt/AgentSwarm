"use client";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import { Textarea } from "@/components/ui/textarea";
import type {
  EditableNodeConfig,
  ExecutionMode,
  MCPStatus,
  ModelOption,
  WorkflowNodeRun,
  WorkflowNodeTopology,
} from "@/types";

import { OutputPanel } from "./OutputPanel";

type NodeInspectorSheetProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  node: WorkflowNodeTopology | null;
  config: EditableNodeConfig | null;
  runNode: WorkflowNodeRun | null;
  models: ModelOption[];
  mcpStatus?: MCPStatus | null;
  disabled?: boolean;
  editEnabled?: boolean;
  onChange: (nodeId: string, patch: Partial<EditableNodeConfig>) => void;
  onResetNodes?: () => void;
};

export function NodeInspectorSheet({
  open,
  onOpenChange,
  node,
  config,
  runNode,
  models,
  mcpStatus,
  disabled,
  editEnabled = true,
  onChange,
  onResetNodes,
}: NodeInspectorSheetProps) {
  if (!node || !config) {
    return (
      <Sheet open={open} onOpenChange={onOpenChange}>
        <SheetContent side="right" className="sm:max-w-md">
          <SheetHeader>
            <SheetTitle>Node</SheetTitle>
            <SheetDescription>Select a node on the graph to configure it.</SheetDescription>
          </SheetHeader>
        </SheetContent>
      </Sheet>
    );
  }

  const locked = disabled || !editEnabled;
  const hasFilesystem = config.tools.includes("filesystem");
  const hasCasper = config.tools.includes("casper");
  const fsTools = mcpStatus?.tools.filter((t) => t.group === "filesystem") ?? [];
  const casperTools = mcpStatus?.tools.filter((t) => t.group === "casper") ?? [];

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent side="right" className="overflow-y-auto sm:max-w-md">
        <SheetHeader>
          <SheetTitle>{config.name || node.name}</SheetTitle>
          <SheetDescription>
            Configure features for <code className="text-xs">{node.id}</code>. Use {"{input_key}"} in
            prompts for run-time inputs.
          </SheetDescription>
        </SheetHeader>

        <div className="mt-6 space-y-4">
          <div className="space-y-2">
            <Label htmlFor="node-name">Display name</Label>
            <Input
              id="node-name"
              value={config.name}
              disabled={locked}
              onChange={(e) => onChange(node.id, { name: e.target.value })}
            />
          </div>

          <div className="space-y-2">
            <Label htmlFor="output-key">Output key</Label>
            <Input
              id="output-key"
              value={config.output_key}
              disabled={locked}
              onChange={(e) => onChange(node.id, { output_key: e.target.value })}
            />
            <p className="text-xs text-muted-foreground">Downstream nodes read this key from context.</p>
          </div>

          <div className="space-y-2">
            <Label>Model</Label>
            <Select
              value={config.model}
              disabled={locked}
              onValueChange={(value) => onChange(node.id, { model: value })}
            >
              <SelectTrigger>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {models.map((model) => (
                  <SelectItem key={model.id} value={model.id}>
                    {model.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          <div className="space-y-2">
            <Label>Execution with siblings</Label>
            <div className="flex gap-2">
              {(["parallel", "serial"] as ExecutionMode[]).map((mode) => (
                <Button
                  key={mode}
                  type="button"
                  variant={config.execution_mode === mode ? "default" : "outline"}
                  size="sm"
                  disabled={locked}
                  onClick={() => onChange(node.id, { execution_mode: mode })}
                  className="capitalize"
                >
                  {mode}
                </Button>
              ))}
            </div>
          </div>

          <div className="space-y-2">
            <Label>MCP integrations</Label>
            <label className="flex items-center gap-2 text-sm">
              <input
                type="checkbox"
                checked={hasFilesystem}
                disabled={locked}
                onChange={(e) => {
                  const tools = e.target.checked
                    ? [...new Set([...config.tools, "filesystem"])]
                    : config.tools.filter((t) => t !== "filesystem");
                  onChange(node.id, { tools });
                }}
                className="rounded border-border"
              />
              Filesystem
              {mcpStatus && (
                <span className="text-xs text-muted-foreground">
                  ({mcpStatus.enabled ? "on" : "off"})
                </span>
              )}
            </label>
            {hasFilesystem && fsTools.length > 0 && (
              <ul className="ml-6 list-disc text-xs text-muted-foreground">
                {fsTools.map((tool) => (
                  <li key={tool.name}>{tool.name}</li>
                ))}
              </ul>
            )}
            <label className="flex items-center gap-2 text-sm">
              <input
                type="checkbox"
                checked={hasCasper}
                disabled={locked}
                onChange={(e) => {
                  const tools = e.target.checked
                    ? [...new Set([...config.tools, "casper"])]
                    : config.tools.filter((t) => t !== "casper");
                  onChange(node.id, { tools });
                }}
                className="rounded border-border"
              />
              Casper
            </label>
            {hasCasper && casperTools.length > 0 && (
              <ul className="ml-6 list-disc text-xs text-muted-foreground">
                {casperTools.map((tool) => (
                  <li key={tool.name}>{tool.name}</li>
                ))}
              </ul>
            )}
          </div>

          <div className="space-y-2">
            <Label htmlFor="persona">Persona</Label>
            <Textarea
              id="persona"
              value={config.persona}
              disabled={locked}
              onChange={(e) => onChange(node.id, { persona: e.target.value })}
              rows={2}
            />
          </div>

          <div className="space-y-2">
            <Label htmlFor="task">Task prompt</Label>
            <Textarea
              id="task"
              value={config.task}
              disabled={locked}
              onChange={(e) => onChange(node.id, { task: e.target.value })}
              rows={5}
            />
          </div>

          {!locked && onResetNodes && (
            <Button variant="outline" size="sm" onClick={onResetNodes}>
              Reset all nodes to saved defaults
            </Button>
          )}

          <OutputPanel
            title="Node output"
            subtitle={runNode?.node_name ?? config.name}
            content={runNode?.content}
            emptyMessage="Output appears when this node completes."
          />
        </div>
      </SheetContent>
    </Sheet>
  );
}
