import type {
  Agent,
  Competition,
  CompetitionCreateInput,
  CompetitionEvaluateResult,
  CSPRStatus,
  MCPStatus,
  ModelOption,
  SeedResponse,
  SwarmHealth,
  WorkflowListItem,
  WorkflowDefinition,
  WorkflowRun,
  WorkflowRunCreateInput,
  WorkflowRunSummary,
  WorkflowTemplate,
} from "@/types";

const API_URL = process.env.NEXT_PUBLIC_API_URL ?? "http://127.0.0.1:8000";

type RequestInitWithBody = RequestInit & {
  body?: string;
};

async function request<T>(path: string, init?: RequestInitWithBody): Promise<T> {
  const response = await fetch(`${API_URL}${path}`, {
    ...init,
    headers: {
      "Content-Type": "application/json",
      ...(init?.headers ?? {}),
    },
    cache: "no-store",
  });

  if (!response.ok) {
    let detail = "Request failed.";
    try {
      const payload = (await response.json()) as { detail?: string };
      if (payload.detail) {
        detail = typeof payload.detail === "string" ? payload.detail : JSON.stringify(payload.detail);
      }
    } catch {
      detail = response.statusText || detail;
    }
    throw new Error(detail);
  }

  if (response.status === 204) {
    return undefined as T;
  }

  return (await response.json()) as T;
}

export const api = {
  swarmHealth: () => request<SwarmHealth>("/swarm/health"),
  mcpStatus: (workspace?: string) =>
    request<MCPStatus>(
      workspace
        ? `/swarm/mcp/status?workspace=${encodeURIComponent(workspace)}`
        : "/swarm/mcp/status",
    ),
  listModels: () => request<ModelOption[]>("/swarm/models"),
  listTemplates: () => request<WorkflowTemplate[]>("/swarm/templates"),
  getTemplate: (templateId: string) => request<WorkflowTemplate>(`/swarm/templates/${templateId}`),
  listWorkflows: () => request<WorkflowListItem[]>("/swarm/workflows"),
  getWorkflow: (workflowId: string) => request<WorkflowListItem>(`/swarm/workflows/${workflowId}`),
  createWorkflow: (payload: {
    name: string;
    description?: string;
    id?: string;
    definition: WorkflowDefinition;
  }) =>
    request<WorkflowListItem>("/swarm/workflows", {
      method: "POST",
      body: JSON.stringify(payload),
    }),
  updateWorkflow: (
    workflowId: string,
    payload: { name?: string; description?: string; definition: WorkflowDefinition },
  ) =>
    request<WorkflowListItem>(`/swarm/workflows/${workflowId}`, {
      method: "PUT",
      body: JSON.stringify(payload),
    }),
  deleteWorkflow: (workflowId: string) =>
    request<void>(`/swarm/workflows/${workflowId}`, { method: "DELETE" }),
  duplicateTemplate: (templateId: string, name?: string) =>
    request<WorkflowListItem>(`/swarm/workflows/from-template/${templateId}`, {
      method: "POST",
      body: JSON.stringify({ name: name ?? null }),
    }),
  createRun: (payload: WorkflowRunCreateInput) =>
    request<WorkflowRun>("/swarm/runs", {
      method: "POST",
      body: JSON.stringify(payload),
    }),
  listRuns: () => request<WorkflowRunSummary[]>("/swarm/runs"),
  getRun: (runId: number) => request<WorkflowRun>(`/swarm/runs/${runId}`),
  csprStatus: () => request<CSPRStatus>("/swarm/mcp/casper/status"),
  seedUsers: () =>
    request<SeedResponse>("/users/seed", {
      method: "POST",
    }),
  listAgents: () => request<Agent[]>("/agents"),
  createCompetition: (payload: CompetitionCreateInput) =>
    request<Competition>("/competitions", {
      method: "POST",
      body: JSON.stringify(payload),
    }),
  getCompetition: (taskId: number) => request<Competition>(`/competitions/${taskId}`),
  startCompetition: (taskId: number) =>
    request<Competition>(`/competitions/${taskId}/compete`, {
      method: "POST",
    }),
  evaluateCompetition: (taskId: number) =>
    request<CompetitionEvaluateResult>(`/competitions/${taskId}/evaluate`, {
      method: "POST",
    }),
};
