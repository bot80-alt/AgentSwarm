"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import { api } from "@/lib/api";
import type {
  ActivityEntry,
  EditableNodeConfig,
  MCPStatus,
  ModelOption,
  SwarmHealth,
  WorkflowDefinition,
  WorkflowDefinitionNode,
  WorkflowInputField,
  WorkflowListItem,
  WorkflowNodeStatus,
  WorkflowNodeTopology,
  WorkflowRun,
  WorkflowRunSummary,
  WorkflowTopology,
} from "@/types";

function formatTime(value: string | null) {
  if (!value) {
    return "--:--:--";
  }
  return new Intl.DateTimeFormat("en-US", {
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  }).format(new Date(value));
}

export function configsFromTopology(nodes: WorkflowNodeTopology[]): Record<string, EditableNodeConfig> {
  return Object.fromEntries(
    nodes.map((node) => [
      node.id,
      {
        node_id: node.id,
        name: node.name,
        output_key: node.output_key,
        task: node.task,
        persona: node.persona,
        model: node.model,
        execution_mode: node.execution_mode,
        tools: [...node.tools],
      },
    ]),
  );
}

function configsFromRun(run: WorkflowRun): Record<string, EditableNodeConfig> {
  return Object.fromEntries(
    run.node_runs.map((node) => [
      node.node_id,
      {
        node_id: node.node_id,
        name: node.node_name,
        output_key: node.output_key,
        task: node.task,
        persona: node.persona,
        model: node.configured_model,
        execution_mode: node.execution_mode,
        tools: [...node.configured_tools],
      },
    ]),
  );
}

function buildNodeStatusMap(run: WorkflowRun | null): Record<string, WorkflowNodeStatus> {
  if (!run) {
    return {};
  }
  return Object.fromEntries(run.node_runs.map((node) => [node.node_id, node.status]));
}

function buildActivityLog(
  run: WorkflowRun | null,
  topology: WorkflowTopology | null,
): ActivityEntry[] {
  if (!run || !topology) {
    return [];
  }

  const entries: ActivityEntry[] = [
    {
      id: `run-${run.id}-created`,
      timestamp: formatTime(run.created_at),
      kind: "info",
      message: `Workflow run #${run.id} created for "${run.product}".`,
    },
  ];

  const rootIds = new Set(topology.layers[0] ?? topology.nodes.filter((n) => n.dependencies.length === 0).map((n) => n.id));
  const parallelRoots = run.node_runs.filter((node) => rootIds.has(node.node_id) && node.started_at);
  if (parallelRoots.length > 1) {
    entries.push({
      id: `run-${run.id}-parallel`,
      timestamp: formatTime(parallelRoots[0]?.started_at ?? run.created_at),
      kind: "parallel",
      message: `Parallel batch: ${parallelRoots.map((node) => node.node_name).join(", ")}`,
    });
  }

  for (const node of run.node_runs) {
    if (node.started_at) {
      entries.push({
        id: `run-${run.id}-${node.node_id}-start`,
        timestamp: formatTime(node.started_at),
        kind: "start",
        message: `${node.node_name} started (${node.configured_model}, ${node.execution_mode}).`,
      });
    }
    if (node.finished_at) {
      entries.push({
        id: `run-${run.id}-${node.node_id}-finish`,
        timestamp: formatTime(node.finished_at),
        kind: "finish",
        message: `${node.node_name} finished (${node.used_mock ? "mock" : node.model ?? "llm"}).`,
      });
    }
  }

  if (run.status === "completed") {
    entries.push({
      id: `run-${run.id}-complete`,
      timestamp: formatTime(run.node_runs.at(-1)?.finished_at ?? run.created_at),
      kind: "complete",
      message: `Workflow completed in ${run.elapsed_seconds?.toFixed(2) ?? "?"}s.`,
    });
  }

  if (run.status === "failed" && run.error_message) {
    entries.push({
      id: `run-${run.id}-error`,
      timestamp: formatTime(run.node_runs.at(-1)?.finished_at ?? run.created_at),
      kind: "error",
      message: run.error_message,
    });
  }

  return entries.sort((a, b) => a.timestamp.localeCompare(b.timestamp));
}

const CAPABILITY_SHOWCASE_TEMPLATE_ID = "capability_showcase";

function demoWorkspacePath(repoRoot: string | null | undefined): string | null {
  if (!repoRoot?.trim()) {
    return null;
  }
  const root = repoRoot.replace(/[\\/]+$/, "");
  const sep = root.includes("\\") ? "\\" : "/";
  return `${root}${sep}demo_workspace`;
}

function inputsFromSchema(schema: WorkflowInputField[]): Record<string, string> {
  return Object.fromEntries(schema.map((field) => [field.key, field.default ?? ""]));
}

function definitionFromWorkflow(item: WorkflowListItem): WorkflowDefinition {
  if (item.definition) {
    return {
      ...item.definition,
      input_schema: item.definition.input_schema?.length
        ? item.definition.input_schema
        : item.input_schema,
    };
  }
  return {
    name: item.name,
    nodes: item.topology.nodes.map((node) => ({
      id: node.id,
      name: node.name,
      persona: node.persona,
      task: node.task,
      dependencies: node.dependencies,
      input_keys: [],
      output_key: node.output_key,
      tools: node.tools,
      model: node.model,
      execution_mode: node.execution_mode,
    })),
    edges: item.topology.edges,
    input_schema: item.input_schema,
    final_output_key: item.final_output_key,
  };
}

function topologyFromDefinition(definition: WorkflowDefinition): WorkflowTopology {
  const nodes: WorkflowNodeTopology[] = definition.nodes.map((node) => ({
    id: node.id,
    name: node.name,
    dependencies: node.dependencies,
    output_key: node.output_key,
    tools: node.tools,
    persona: node.persona,
    task: node.task,
    model: node.model,
    execution_mode: node.execution_mode,
  }));
  return {
    name: definition.name,
    layers: [],
    nodes,
    edges: definition.edges,
  };
}

function mergeTopologyIntoDefinition(
  definition: WorkflowDefinition,
  topology: WorkflowTopology,
  nodeConfigs: Record<string, EditableNodeConfig>,
): WorkflowDefinition {
  const nodes: WorkflowDefinitionNode[] = topology.nodes.map((node) => {
    const config = nodeConfigs[node.id];
    return {
      id: node.id,
      name: config?.name ?? node.name,
      persona: config?.persona ?? node.persona,
      task: config?.task ?? node.task,
      dependencies: node.dependencies,
      input_keys: [],
      output_key: config?.output_key ?? node.output_key,
      tools: config?.tools ?? node.tools,
      model: config?.model ?? node.model,
      execution_mode: config?.execution_mode ?? node.execution_mode,
    };
  });
  return {
    ...definition,
    name: definition.name,
    nodes,
    edges: topology.edges,
    final_output_key:
      nodes.some((n) => n.output_key === definition.final_output_key)
        ? definition.final_output_key
        : (nodes.at(-1)?.output_key ?? definition.final_output_key),
  };
}

function blankDefinition(): WorkflowDefinition {
  const nodeId = `agent_${Date.now().toString(36)}`;
  return {
    name: "Untitled workflow",
    nodes: [
      {
        id: nodeId,
        name: "Agent 1",
        persona: "You are a helpful specialist agent.",
        task: "Complete the task for {product}. Audience: {target_audience}. Voice: {brand_voice}.",
        dependencies: [],
        input_keys: [],
        output_key: "agent_1_output",
        tools: [],
        model: "gpt-4o-mini",
        execution_mode: "parallel",
      },
    ],
    edges: [],
    input_schema: [
      { key: "product", label: "Product", default: "My Product", required: true },
      { key: "target_audience", label: "Target audience", default: "general audience", required: true },
      { key: "brand_voice", label: "Brand voice", default: "clear and confident", required: true },
    ],
    final_output_key: "agent_1_output",
  };
}

export function useSwarmRun() {
  const [health, setHealth] = useState<SwarmHealth | null>(null);
  const [mcpStatus, setMcpStatus] = useState<MCPStatus | null>(null);
  const [models, setModels] = useState<ModelOption[]>([]);
  const [workflows, setWorkflows] = useState<WorkflowListItem[]>([]);
  const [workflow, setWorkflow] = useState<WorkflowListItem | null>(null);
  const [definition, setDefinition] = useState<WorkflowDefinition | null>(null);
  const [topology, setTopology] = useState<WorkflowTopology | null>(null);
  const [nodeConfigs, setNodeConfigs] = useState<Record<string, EditableNodeConfig>>({});
  const [inputs, setInputs] = useState<Record<string, string>>({});
  const [envVars, setEnvVars] = useState<{ key: string; value: string }[]>([]);
  const [mcpWorkspace, setMcpWorkspace] = useState("");
  const [activeRun, setActiveRun] = useState<WorkflowRun | null>(null);
  const [recentRuns, setRecentRuns] = useState<WorkflowRunSummary[]>([]);
  const [isHistoryLoading, setIsHistoryLoading] = useState(true);
  const [selectedNodeId, setSelectedNodeId] = useState<string | null>(null);
  const [isLaunching, setIsLaunching] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [dirty, setDirty] = useState(false);
  const [editMode, setEditMode] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const seenStatusRef = useRef<Record<string, WorkflowNodeStatus>>({});

  const isRunLocked = activeRun?.status === "running" || activeRun?.status === "pending";
  const isBuiltin = workflow?.source === "builtin";
  const canvasMode: "view" | "edit" = isRunLocked ? "view" : editMode ? "edit" : "view";

  const nodeStatus = useMemo(() => buildNodeStatusMap(activeRun), [activeRun]);
  const activity = useMemo(() => buildActivityLog(activeRun, topology), [activeRun, topology]);

  const nodeMeta = useMemo(
    () =>
      Object.fromEntries(
        Object.values(nodeConfigs).map((config) => [
          config.node_id,
          {
            model: config.model,
            execution_mode: config.execution_mode,
            label: config.name,
          },
        ]),
      ),
    [nodeConfigs],
  );

  const product = inputs.product ?? "";
  const targetAudience = inputs.target_audience ?? "";
  const brandVoice = inputs.brand_voice ?? "";

  const loadRecentRuns = useCallback(async () => {
    setIsHistoryLoading(true);
    try {
      const runs = await api.listRuns();
      setRecentRuns(runs);
    } finally {
      setIsHistoryLoading(false);
    }
  }, []);

  const refreshWorkflows = useCallback(async () => {
    const list = await api.listWorkflows();
    setWorkflows(list);
    return list;
  }, []);

  const applyWorkflow = useCallback(
    (item: WorkflowListItem, healthSnapshot: SwarmHealth | null, clearRun: boolean) => {
      const nextDef = definitionFromWorkflow(item);
      const nextTopo = topologyFromDefinition(nextDef);
      setWorkflow(item);
      setDefinition(nextDef);
      setTopology(nextTopo);
      setNodeConfigs(configsFromTopology(nextTopo.nodes));
      setInputs(inputsFromSchema(nextDef.input_schema));
      setEnvVars([]);
      setSelectedNodeId(nextTopo.nodes[0]?.id ?? null);
      setDirty(false);
      setEditMode(item.source === "custom");
      if (item.id === CAPABILITY_SHOWCASE_TEMPLATE_ID) {
        setMcpWorkspace(demoWorkspacePath(healthSnapshot?.mcp_workspace) ?? healthSnapshot?.mcp_workspace ?? "");
      } else {
        setMcpWorkspace(
          nextDef.default_mcp_workspace ?? healthSnapshot?.mcp_workspace ?? "",
        );
      }
      if (clearRun) {
        setActiveRun(null);
        setError(null);
      }
    },
    [],
  );

  const loadBootstrap = useCallback(async () => {
    const [healthResponse, modelOptions, workflowList, mcp] = await Promise.all([
      api.swarmHealth(),
      api.listModels(),
      api.listWorkflows(),
      api.mcpStatus().catch(() => null),
    ]);
    setHealth(healthResponse);
    setModels(modelOptions);
    setWorkflows(workflowList);
    setMcpStatus(mcp);
    const first = workflowList[0] ?? null;
    if (first) {
      applyWorkflow(first, healthResponse, false);
      if (first.id !== CAPABILITY_SHOWCASE_TEMPLATE_ID) {
        setMcpWorkspace(healthResponse.mcp_workspace ?? "");
      }
    }
    await loadRecentRuns();
  }, [applyWorkflow, loadRecentRuns]);

  useEffect(() => {
    void loadBootstrap().catch((bootstrapError) => {
      setError(bootstrapError instanceof Error ? bootstrapError.message : "Failed to connect to backend.");
    });
  }, [loadBootstrap]);

  useEffect(() => {
    if (!activeRun || (activeRun.status !== "pending" && activeRun.status !== "running")) {
      return;
    }

    const interval = window.setInterval(() => {
      void api
        .getRun(activeRun.id)
        .then((nextRun) => {
          setActiveRun(nextRun);
          setError(null);
          if (nextRun.status === "completed" || nextRun.status === "failed") {
            void loadRecentRuns();
          }
        })
        .catch((pollError) => {
          setError(pollError instanceof Error ? pollError.message : "Polling failed.");
        });
    }, 1000);

    return () => window.clearInterval(interval);
  }, [activeRun, loadRecentRuns]);

  useEffect(() => {
    if (!activeRun) {
      return;
    }
    for (const node of activeRun.node_runs) {
      seenStatusRef.current[node.node_id] = node.status;
    }
  }, [activeRun]);

  function handleNodeConfigChange(nodeId: string, patch: Partial<EditableNodeConfig>) {
    setNodeConfigs((current) => {
      const next = { ...current, [nodeId]: { ...current[nodeId], ...patch } };
      setTopology((topo) => {
        if (!topo) {
          return topo;
        }
        return {
          ...topo,
          nodes: topo.nodes.map((node) =>
            node.id === nodeId
              ? {
                  ...node,
                  name: patch.name ?? next[nodeId].name,
                  output_key: patch.output_key ?? next[nodeId].output_key,
                  persona: patch.persona ?? next[nodeId].persona,
                  task: patch.task ?? next[nodeId].task,
                  model: patch.model ?? next[nodeId].model,
                  execution_mode: patch.execution_mode ?? next[nodeId].execution_mode,
                  tools: patch.tools ?? next[nodeId].tools,
                }
              : node,
          ),
        };
      });
      return next;
    });
    setDirty(true);
  }

  function handleTopologyChange(nextTopology: WorkflowTopology) {
    setTopology(nextTopology);
    setNodeConfigs((current) => {
      const next: Record<string, EditableNodeConfig> = {};
      for (const node of nextTopology.nodes) {
        next[node.id] = current[node.id] ?? {
          node_id: node.id,
          name: node.name,
          output_key: node.output_key,
          task: node.task,
          persona: node.persona,
          model: node.model,
          execution_mode: node.execution_mode,
          tools: [...node.tools],
        };
      }
      return next;
    });
    setDirty(true);
  }

  function setInputValue(key: string, value: string) {
    setInputs((current) => ({ ...current, [key]: value }));
  }

  function setProduct(value: string) {
    setInputValue("product", value);
  }

  function setTargetAudience(value: string) {
    setInputValue("target_audience", value);
  }

  function setBrandVoice(value: string) {
    setInputValue("brand_voice", value);
  }

  function setInputSchema(schema: WorkflowInputField[]) {
    setDefinition((current) => (current ? { ...current, input_schema: schema } : current));
    setInputs((current) => {
      const next = { ...current };
      for (const field of schema) {
        if (!(field.key in next)) {
          next[field.key] = field.default ?? "";
        }
      }
      for (const key of Object.keys(next)) {
        if (!schema.some((f) => f.key === key) && !["product", "target_audience", "brand_voice"].includes(key)) {
          // keep values for removed keys out of schema merge only
        }
      }
      return next;
    });
    setDirty(true);
  }

  function setFinalOutputKey(key: string) {
    setDefinition((current) => (current ? { ...current, final_output_key: key } : current));
    setDirty(true);
  }

  function addAgentNode() {
    if (!topology || isRunLocked) {
      return;
    }
    const index = topology.nodes.length + 1;
    const id = `agent_${Date.now().toString(36)}`;
    const outputKey = `agent_${index}_output`;
    const node: WorkflowNodeTopology = {
      id,
      name: `Agent ${index}`,
      dependencies: [],
      output_key: outputKey,
      tools: [],
      persona: "You are a helpful specialist agent.",
      task: "Complete your assigned task using upstream context and {product}.",
      model: models[0]?.id ?? "gpt-4o-mini",
      execution_mode: "parallel",
    };
    const nextTopo: WorkflowTopology = {
      ...topology,
      nodes: [...topology.nodes, node],
    };
    setTopology(nextTopo);
    setNodeConfigs((current) => ({
      ...current,
      [id]: {
        node_id: id,
        name: node.name,
        output_key: outputKey,
        task: node.task,
        persona: node.persona,
        model: node.model,
        execution_mode: node.execution_mode,
        tools: [],
      },
    }));
    setSelectedNodeId(id);
    setDirty(true);
  }

  function buildMergedDefinition(): WorkflowDefinition | null {
    if (!definition || !topology) {
      return null;
    }
    return mergeTopologyIntoDefinition(definition, topology, nodeConfigs);
  }

  async function handleSaveWorkflow() {
    const merged = buildMergedDefinition();
    if (!merged || !workflow) {
      setError("Nothing to save.");
      return;
    }
    setIsSaving(true);
    setError(null);
    try {
      if (isBuiltin) {
        const created = await api.duplicateTemplate(workflow.id, `${workflow.name} (copy)`);
        const updated = await api.updateWorkflow(created.id, {
          name: merged.name || created.name,
          description: created.description,
          definition: { ...merged, name: merged.name || created.name },
        });
        await refreshWorkflows();
        applyWorkflow(updated, health, true);
      } else {
        const updated = await api.updateWorkflow(workflow.id, {
          name: merged.name,
          description: workflow.description,
          definition: merged,
        });
        await refreshWorkflows();
        applyWorkflow(updated, health, false);
      }
      setDirty(false);
    } catch (saveError) {
      setError(saveError instanceof Error ? saveError.message : "Could not save workflow.");
    } finally {
      setIsSaving(false);
    }
  }

  async function handleNewWorkflow() {
    if (isRunLocked || isLaunching) {
      return;
    }
    setIsSaving(true);
    setError(null);
    try {
      const blank = blankDefinition();
      const created = await api.createWorkflow({
        name: blank.name,
        description: "Custom workflow",
        definition: blank,
      });
      await refreshWorkflows();
      applyWorkflow(created, health, true);
      setEditMode(true);
    } catch (createError) {
      setError(createError instanceof Error ? createError.message : "Could not create workflow.");
    } finally {
      setIsSaving(false);
    }
  }

  async function handleDuplicateFromTemplate(templateId: string) {
    setIsSaving(true);
    setError(null);
    try {
      const created = await api.duplicateTemplate(templateId);
      await refreshWorkflows();
      applyWorkflow(created, health, true);
      setEditMode(true);
    } catch (dupError) {
      setError(dupError instanceof Error ? dupError.message : "Could not duplicate template.");
    } finally {
      setIsSaving(false);
    }
  }

  function mergeLaunchInputs(): Record<string, string> {
    const merged = { ...inputs };
    for (const row of envVars) {
      if (row.key.trim()) {
        merged[row.key.trim()] = row.value;
      }
    }
    return merged;
  }

  async function handleLaunch() {
    const merged = buildMergedDefinition();
    if (!merged || !workflow) {
      setError("No workflow loaded.");
      return;
    }
    const launchInputs = mergeLaunchInputs();
    for (const field of merged.input_schema) {
      if (field.required && !launchInputs[field.key]?.trim()) {
        setError(`Required input missing: ${field.label}`);
        return;
      }
    }

    setIsLaunching(true);
    setError(null);
    seenStatusRef.current = {};

    try {
      const nodePayload = Object.values(nodeConfigs).map((config) => ({
        node_id: config.node_id,
        task: config.task,
        persona: config.persona,
        model: config.model,
        execution_mode: config.execution_mode,
        tools: config.tools,
      }));

      const run = await api.createRun({
        workflow_id: workflow.id,
        template_id: isBuiltin ? workflow.id : undefined,
        inputs: launchInputs,
        product: launchInputs.product,
        target_audience: launchInputs.target_audience,
        brand_voice: launchInputs.brand_voice,
        mcp_workspace: mcpWorkspace.trim() || null,
        nodes: nodePayload,
        definition: dirty || !isBuiltin ? merged : undefined,
      });
      setActiveRun(run);
      setNodeConfigs(configsFromRun(run));
      if (run.inputs) {
        setInputs((current) => ({ ...current, ...run.inputs }));
      }
      if (run.mcp_workspace) {
        setMcpWorkspace(run.mcp_workspace);
      }
      setSelectedNodeId(run.node_runs[0]?.node_id ?? null);
      void loadRecentRuns();
    } catch (launchError) {
      setError(launchError instanceof Error ? launchError.message : "Could not launch workflow.");
    } finally {
      setIsLaunching(false);
    }
  }

  async function handleSelectRun(runId: number) {
    setError(null);
    try {
      const run = await api.getRun(runId);
      setActiveRun(run);
      setNodeConfigs(configsFromRun(run));
      if (run.inputs) {
        setInputs((current) => ({ ...current, ...run.inputs }));
      } else {
        setInputs((current) => ({
          ...current,
          product: run.product,
          target_audience: run.target_audience,
          brand_voice: run.brand_voice,
        }));
      }
      if (run.mcp_workspace) {
        setMcpWorkspace(run.mcp_workspace);
      }
      const matchId = run.workflow_id || run.template_id;
      const match = workflows.find((w) => w.id === matchId);
      if (match) {
        applyWorkflow(match, health, false);
        setActiveRun(run);
        setNodeConfigs(configsFromRun(run));
      }
      const firstCompleted = run.node_runs.find((node) => node.status === "completed");
      setSelectedNodeId(firstCompleted?.node_id ?? run.node_runs[0]?.node_id ?? null);
      setEditMode(false);
    } catch (selectError) {
      setError(selectError instanceof Error ? selectError.message : "Could not load run.");
    }
  }

  function handleResetNodes() {
    if (!workflow) {
      return;
    }
    const nextDef = definitionFromWorkflow(workflow);
    const nextTopo = topologyFromDefinition(nextDef);
    setDefinition(nextDef);
    setTopology(nextTopo);
    setNodeConfigs(configsFromTopology(nextTopo.nodes));
    setDirty(false);
  }

  function handleNewRun() {
    if (!workflow || isRunLocked || isLaunching) {
      return;
    }
    const nextDef = definitionFromWorkflow(workflow);
    setActiveRun(null);
    setInputs(inputsFromSchema(nextDef.input_schema));
    setEnvVars([]);
    setNodeConfigs(configsFromTopology(topologyFromDefinition(nextDef).nodes));
    setSelectedNodeId(nextDef.nodes[0]?.id ?? null);
    setError(null);
    seenStatusRef.current = {};
    setEditMode(workflow.source === "custom");
  }

  function selectWorkflow(workflowId: string) {
    if (isRunLocked) {
      return;
    }
    const next = workflows.find((item) => item.id === workflowId);
    if (!next || next.id === workflow?.id) {
      return;
    }
    applyWorkflow(next, health, true);
  }

  // Back-compat aliases for templates
  const templates = workflows.map((w) => ({
    id: w.id,
    name: w.name,
    description: w.description,
    default_product: w.input_schema.find((f) => f.key === "product")?.default ?? "",
    default_target_audience: w.input_schema.find((f) => f.key === "target_audience")?.default ?? "",
    default_brand_voice: w.input_schema.find((f) => f.key === "brand_voice")?.default ?? "",
    final_output_key: w.final_output_key,
    topology: w.topology,
  }));

  const template = workflow
    ? {
        id: workflow.id,
        name: workflow.name,
        description: workflow.description,
        default_product: inputs.product ?? "",
        default_target_audience: inputs.target_audience ?? "",
        default_brand_voice: inputs.brand_voice ?? "",
        final_output_key: workflow.final_output_key,
        topology: topology ?? workflow.topology,
      }
    : null;

  const runningCount = activeRun?.node_runs.filter((node) => node.status === "running").length ?? 0;
  const completedCount = activeRun?.node_runs.filter((node) => node.status === "completed").length ?? 0;
  const totalNodes = activeRun?.node_runs.length ?? topology?.nodes.length ?? 0;

  return {
    health,
    mcpStatus,
    models,
    workflows,
    workflow,
    definition,
    setDefinitionName: (name: string) => {
      setDefinition((current) => (current ? { ...current, name } : current));
      setDirty(true);
    },
    topology,
    nodeConfigs,
    inputs,
    setInputValue,
    inputSchema: definition?.input_schema ?? [],
    setInputSchema,
    finalOutputKey: definition?.final_output_key ?? "",
    setFinalOutputKey,
    envVars,
    setEnvVars,
    product,
    setProduct,
    targetAudience,
    setTargetAudience,
    brandVoice,
    setBrandVoice,
    mcpWorkspace,
    setMcpWorkspace,
    activeRun,
    recentRuns,
    isHistoryLoading,
    selectedNodeId,
    setSelectedNodeId,
    isLaunching,
    isSaving,
    dirty,
    editMode,
    setEditMode,
    canvasMode,
    isBuiltin,
    error,
    setError,
    isRunLocked,
    nodeStatus,
    nodeMeta,
    activity,
    handleNodeConfigChange,
    handleTopologyChange,
    handleLaunch,
    handleSelectRun,
    handleResetNodes,
    handleNewRun,
    handleNewWorkflow,
    handleSaveWorkflow,
    handleDuplicateFromTemplate,
    addAgentNode,
    selectWorkflow,
    selectTemplate: selectWorkflow,
    templates,
    template,
    runningCount,
    completedCount,
    totalNodes,
  };
}
