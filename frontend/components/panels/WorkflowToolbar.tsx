"use client";

import { FilePlus2, LayoutTemplate, Plus, Save } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";

type WorkflowToolbarProps = {
  workflowName: string;
  onNameChange: (name: string) => void;
  dirty: boolean;
  isBuiltin: boolean;
  isSaving: boolean;
  disabled?: boolean;
  editMode: boolean;
  onEditModeChange: (value: boolean) => void;
  onSave: () => void;
  onNewWorkflow: () => void;
  onAddNode: () => void;
  onDuplicate?: () => void;
};

export function WorkflowToolbar({
  workflowName,
  onNameChange,
  dirty,
  isBuiltin,
  isSaving,
  disabled,
  editMode,
  onEditModeChange,
  onSave,
  onNewWorkflow,
  onAddNode,
  onDuplicate,
}: WorkflowToolbarProps) {
  return (
    <div className="absolute left-3 top-3 z-10 flex max-w-[calc(100%-1.5rem)] flex-wrap items-center gap-2 rounded-md border border-border bg-card/95 p-2 shadow-sm backdrop-blur">
      <Input
        value={workflowName}
        onChange={(e) => onNameChange(e.target.value)}
        disabled={disabled || isBuiltin}
        className="h-8 w-44 text-sm"
        placeholder="Workflow name"
      />
      {dirty && <span className="text-xs text-amber-600">Unsaved</span>}
      {isBuiltin && <span className="text-xs text-muted-foreground">Template</span>}
      <Button
        type="button"
        size="sm"
        variant={editMode ? "default" : "outline"}
        disabled={disabled}
        onClick={() => onEditModeChange(!editMode)}
        className={cn("h-8")}
      >
        {editMode ? "Editing" : "View"}
      </Button>
      <Button type="button" size="sm" variant="outline" disabled={disabled} onClick={onAddNode} className="h-8">
        <Plus className="mr-1 h-3.5 w-3.5" />
        Node
      </Button>
      <Button
        type="button"
        size="sm"
        variant="outline"
        disabled={disabled || isSaving}
        onClick={onSave}
        className="h-8"
      >
        <Save className="mr-1 h-3.5 w-3.5" />
        {isBuiltin ? "Save as copy" : isSaving ? "Saving…" : "Save"}
      </Button>
      <Button
        type="button"
        size="sm"
        variant="outline"
        disabled={disabled || isSaving}
        onClick={onNewWorkflow}
        className="h-8"
      >
        <FilePlus2 className="mr-1 h-3.5 w-3.5" />
        New workflow
      </Button>
      {isBuiltin && onDuplicate && (
        <Button type="button" size="sm" variant="ghost" disabled={disabled || isSaving} onClick={onDuplicate} className="h-8">
          <LayoutTemplate className="mr-1 h-3.5 w-3.5" />
          Duplicate
        </Button>
      )}
    </div>
  );
}
