"use client";

import { Plus, Trash2 } from "lucide-react";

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
  MCPStatus,
  SwarmHealth,
  WorkflowInputField,
  WorkflowListItem,
} from "@/types";

type LaunchConfigSheetProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  workflows: WorkflowListItem[];
  workflow: WorkflowListItem | null;
  inputSchema: WorkflowInputField[];
  inputs: Record<string, string>;
  envVars: { key: string; value: string }[];
  finalOutputKey: string;
  mcpWorkspace: string;
  health: SwarmHealth | null;
  mcpStatus: MCPStatus | null;
  disabled?: boolean;
  onWorkflowChange: (workflowId: string) => void;
  onInputChange: (key: string, value: string) => void;
  onEnvVarsChange: (rows: { key: string; value: string }[]) => void;
  onInputSchemaChange: (schema: WorkflowInputField[]) => void;
  onFinalOutputKeyChange: (key: string) => void;
  onMcpWorkspaceChange: (value: string) => void;
  onDuplicateTemplate?: (templateId: string) => void;
  editSchemaEnabled?: boolean;
};

export function LaunchConfigSheet({
  open,
  onOpenChange,
  workflows,
  workflow,
  inputSchema,
  inputs,
  envVars,
  finalOutputKey,
  mcpWorkspace,
  health,
  mcpStatus,
  disabled,
  onWorkflowChange,
  onInputChange,
  onEnvVarsChange,
  onInputSchemaChange,
  onFinalOutputKeyChange,
  onMcpWorkspaceChange,
  onDuplicateTemplate,
  editSchemaEnabled,
}: LaunchConfigSheetProps) {
  const outputKeys = workflow?.topology.nodes.map((n) => n.output_key) ?? [];

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent side="right" className="overflow-y-auto sm:max-w-md">
        <SheetHeader>
          <SheetTitle>Launch settings</SheetTitle>
          <SheetDescription>
            Workflow inputs and env vars are interpolated into prompts as {"{key}"}.
          </SheetDescription>
        </SheetHeader>

        <div className="mt-6 space-y-4">
          <div className="space-y-2">
            <Label>Workflow</Label>
            <Select
              value={workflow?.id}
              onValueChange={onWorkflowChange}
              disabled={disabled || workflows.length === 0}
            >
              <SelectTrigger aria-label="Workflow">
                <SelectValue placeholder="Select a workflow" />
              </SelectTrigger>
              <SelectContent>
                {workflows.map((item) => (
                  <SelectItem key={item.id} value={item.id}>
                    {item.name}
                    {item.source === "builtin" ? " (template)" : ""}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            {workflow?.description ? (
              <p className="text-xs text-muted-foreground">{workflow.description}</p>
            ) : null}
            {workflow?.source === "builtin" && onDuplicateTemplate && (
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={disabled}
                onClick={() => onDuplicateTemplate(workflow.id)}
              >
                Duplicate as editable workflow
              </Button>
            )}
          </div>

          {editSchemaEnabled && (
            <div className="space-y-2 rounded-md border border-border p-3">
              <div className="flex items-center justify-between">
                <Label>Input schema</Label>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={disabled}
                  onClick={() =>
                    onInputSchemaChange([
                      ...inputSchema,
                      {
                        key: `var_${inputSchema.length + 1}`,
                        label: `Variable ${inputSchema.length + 1}`,
                        default: "",
                        required: false,
                      },
                    ])
                  }
                >
                  <Plus className="mr-1 h-3 w-3" />
                  Field
                </Button>
              </div>
              {inputSchema.map((field, index) => (
                <div key={`${field.key}-${index}`} className="grid grid-cols-[1fr_1fr_auto] gap-2">
                  <Input
                    value={field.key}
                    disabled={disabled}
                    placeholder="key"
                    onChange={(e) => {
                      const next = [...inputSchema];
                      next[index] = { ...field, key: e.target.value };
                      onInputSchemaChange(next);
                    }}
                  />
                  <Input
                    value={field.label}
                    disabled={disabled}
                    placeholder="label"
                    onChange={(e) => {
                      const next = [...inputSchema];
                      next[index] = { ...field, label: e.target.value };
                      onInputSchemaChange(next);
                    }}
                  />
                  <Button
                    type="button"
                    size="icon"
                    variant="ghost"
                    disabled={disabled}
                    onClick={() => onInputSchemaChange(inputSchema.filter((_, i) => i !== index))}
                  >
                    <Trash2 className="h-4 w-4" />
                  </Button>
                </div>
              ))}
              {outputKeys.length > 0 && (
                <div className="space-y-1 pt-2">
                  <Label>Final output key</Label>
                  <Select
                    value={finalOutputKey}
                    onValueChange={onFinalOutputKeyChange}
                    disabled={disabled}
                  >
                    <SelectTrigger>
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {outputKeys.map((key) => (
                        <SelectItem key={key} value={key}>
                          {key}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
              )}
            </div>
          )}

          {inputSchema.map((field) => (
            <div key={field.key} className="space-y-2">
              <Label htmlFor={`input-${field.key}`}>
                {field.label}
                {field.required ? " *" : ""}
              </Label>
              {field.key === "target_audience" || (inputs[field.key]?.length ?? 0) > 60 ? (
                <Textarea
                  id={`input-${field.key}`}
                  value={inputs[field.key] ?? ""}
                  onChange={(e) => onInputChange(field.key, e.target.value)}
                  disabled={disabled}
                  rows={3}
                />
              ) : (
                <Input
                  id={`input-${field.key}`}
                  value={inputs[field.key] ?? ""}
                  onChange={(e) => onInputChange(field.key, e.target.value)}
                  disabled={disabled}
                />
              )}
            </div>
          ))}

          <div className="space-y-2 rounded-md border border-border p-3">
            <div className="flex items-center justify-between">
              <Label>Extra env vars</Label>
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={disabled}
                onClick={() => onEnvVarsChange([...envVars, { key: "", value: "" }])}
              >
                <Plus className="mr-1 h-3 w-3" />
                Add
              </Button>
            </div>
            {envVars.length === 0 && (
              <p className="text-xs text-muted-foreground">Optional key/value pairs merged into inputs.</p>
            )}
            {envVars.map((row, index) => (
              <div key={index} className="grid grid-cols-[1fr_1fr_auto] gap-2">
                <Input
                  value={row.key}
                  placeholder="KEY"
                  disabled={disabled}
                  onChange={(e) => {
                    const next = [...envVars];
                    next[index] = { ...row, key: e.target.value };
                    onEnvVarsChange(next);
                  }}
                />
                <Input
                  value={row.value}
                  placeholder="value"
                  disabled={disabled}
                  onChange={(e) => {
                    const next = [...envVars];
                    next[index] = { ...row, value: e.target.value };
                    onEnvVarsChange(next);
                  }}
                />
                <Button
                  type="button"
                  size="icon"
                  variant="ghost"
                  disabled={disabled}
                  onClick={() => onEnvVarsChange(envVars.filter((_, i) => i !== index))}
                >
                  <Trash2 className="h-4 w-4" />
                </Button>
              </div>
            ))}
          </div>

          <div className="space-y-2">
            <Label htmlFor="mcp-workspace">MCP workspace</Label>
            <Input
              id="mcp-workspace"
              value={mcpWorkspace}
              onChange={(e) => onMcpWorkspaceChange(e.target.value)}
              placeholder={health?.mcp_workspace ?? "Repo root (default)"}
              disabled={disabled}
            />
            {mcpStatus && (
              <p className="text-xs text-muted-foreground">
                MCP {mcpStatus.enabled ? "enabled" : "disabled"}
                {mcpStatus.workspace_root ? ` · ${mcpStatus.workspace_root}` : ""}
                {mcpStatus.error ? ` · ${mcpStatus.error}` : ""}
              </p>
            )}
          </div>
        </div>
      </SheetContent>
    </Sheet>
  );
}
