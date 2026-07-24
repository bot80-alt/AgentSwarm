"use client";

import {
  Background,
  BackgroundVariant,
  Controls,
  MiniMap,
  Panel,
  ReactFlow,
  ReactFlowProvider,
  addEdge,
  useEdgesState,
  useNodesState,
  useReactFlow,
  type Connection,
  type Edge,
  type Node,
  type NodeTypes,
} from "@xyflow/react";
import { useCallback, useEffect, useMemo } from "react";

import { ZoomSlider } from "@/components/ui/zoom-slider";
import type { ExecutionMode, WorkflowNodeStatus, WorkflowTopology } from "@/types";

import { AgentNode } from "./AgentNode";
import { topologyToFlow, type AgentNodeData } from "./topologyToFlow";

const nodeTypes: NodeTypes = {
  agent: AgentNode,
};

type WorkflowCanvasProps = {
  topology: WorkflowTopology;
  nodeStatus: Record<string, WorkflowNodeStatus>;
  nodeMeta: Record<string, { model: string; execution_mode: ExecutionMode; label?: string }>;
  selectedNodeId: string | null;
  onSelectNode: (nodeId: string) => void;
  mode?: "view" | "edit";
  onTopologyChange?: (topology: WorkflowTopology) => void;
};

function FitViewOnLoad({ topologyKey }: { topologyKey: string }) {
  const { fitView } = useReactFlow();

  useEffect(() => {
    const timer = window.setTimeout(() => {
      void fitView({ padding: 0.2, duration: 300 });
    }, 50);
    return () => window.clearTimeout(timer);
  }, [fitView, topologyKey]);

  return null;
}

function flowToTopology(
  name: string,
  nodes: Node<AgentNodeData>[],
  edges: Edge[],
  topology: WorkflowTopology,
): WorkflowTopology {
  const byId = Object.fromEntries(topology.nodes.map((n) => [n.id, n]));
  const nextNodes = nodes.map((node) => {
    const existing = byId[node.id];
    return {
      id: node.id,
      name: node.data.label || existing?.name || node.id,
      dependencies: edges.filter((e) => e.target === node.id).map((e) => e.source),
      output_key: existing?.output_key ?? `${node.id}_output`,
      tools: existing?.tools ?? [],
      persona: existing?.persona ?? "You are a helpful agent.",
      task: existing?.task ?? "Complete your assigned task.",
      model: existing?.model ?? "gpt-4o-mini",
      execution_mode: existing?.execution_mode ?? ("parallel" as ExecutionMode),
    };
  });
  const nextEdges = edges.map((edge) => ({ from: edge.source, to: edge.target }));
  return {
    name,
    layers: [],
    nodes: nextNodes,
    edges: nextEdges,
  };
}

function WorkflowCanvasInner({
  topology,
  nodeStatus,
  nodeMeta,
  selectedNodeId,
  onSelectNode,
  mode = "view",
  onTopologyChange,
}: WorkflowCanvasProps) {
  const isEdit = mode === "edit";
  const topologyKey = useMemo(
    () =>
      `${topology.name}:${topology.nodes.map((n) => n.id).join(",")}:${topology.edges
        .map((e) => `${e.from}->${e.to}`)
        .join(",")}`,
    [topology],
  );

  const seedKey = isEdit
    ? topologyKey
    : `${topologyKey}:${JSON.stringify(nodeStatus)}:${selectedNodeId}`;

  const initial = useMemo(
    () => topologyToFlow(topology, nodeStatus, nodeMeta, selectedNodeId),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [seedKey],
  );

  const [nodes, setNodes, onNodesChange] = useNodesState<Node<AgentNodeData>>(initial.nodes);
  const [edges, setEdges, onEdgesChange] = useEdgesState(initial.edges);

  useEffect(() => {
    setNodes(initial.nodes);
    setEdges(initial.edges);
  }, [initial.nodes, initial.edges, setNodes, setEdges]);

  useEffect(() => {
    setNodes((current) =>
      current.map((node) => {
        const meta = nodeMeta[node.id];
        const topo = topology.nodes.find((n) => n.id === node.id);
        return {
          ...node,
          data: {
            ...node.data,
            label: meta?.label ?? topo?.name ?? node.data.label,
            model: meta?.model ?? topo?.model ?? node.data.model,
            executionMode: meta?.execution_mode ?? topo?.execution_mode ?? node.data.executionMode,
            status: nodeStatus[node.id] ?? "pending",
            selected: selectedNodeId === node.id,
          },
        };
      }),
    );
  }, [nodeMeta, nodeStatus, selectedNodeId, setNodes, topology.nodes]);

  const emitTopology = useCallback(
    (nextNodes: Node<AgentNodeData>[], nextEdges: Edge[]) => {
      if (!onTopologyChange) {
        return;
      }
      onTopologyChange(flowToTopology(topology.name, nextNodes, nextEdges, topology));
    },
    [onTopologyChange, topology],
  );

  const onConnect = useCallback(
    (connection: Connection) => {
      if (!isEdit) {
        return;
      }
      setEdges((eds) => {
        const next = addEdge(
          {
            ...connection,
            type: "smoothstep",
            style: { stroke: "hsl(var(--border))", strokeWidth: 1.5 },
          },
          eds,
        );
        setNodes((currentNodes) => {
          emitTopology(currentNodes, next);
          return currentNodes;
        });
        return next;
      });
    },
    [emitTopology, isEdit, setEdges, setNodes],
  );

  const handleNodesChange = useCallback(
    (changes: Parameters<typeof onNodesChange>[0]) => {
      onNodesChange(changes);
      if (!isEdit || !onTopologyChange) {
        return;
      }
      queueMicrotask(() => {
        setNodes((current) => {
          setEdges((currentEdges) => {
            emitTopology(current, currentEdges);
            return currentEdges;
          });
          return current;
        });
      });
    },
    [emitTopology, isEdit, onNodesChange, onTopologyChange, setEdges, setNodes],
  );

  const handleEdgesChange = useCallback(
    (changes: Parameters<typeof onEdgesChange>[0]) => {
      onEdgesChange(changes);
      if (!isEdit || !onTopologyChange) {
        return;
      }
      queueMicrotask(() => {
        setEdges((currentEdges) => {
          setNodes((currentNodes) => {
            emitTopology(currentNodes, currentEdges);
            return currentNodes;
          });
          return currentEdges;
        });
      });
    },
    [emitTopology, isEdit, onEdgesChange, onTopologyChange, setEdges, setNodes],
  );

  return (
    <div className="h-full w-full">
      <ReactFlow
        nodes={nodes}
        edges={edges}
        nodeTypes={nodeTypes}
        nodesDraggable={isEdit}
        nodesConnectable={isEdit}
        elementsSelectable
        deleteKeyCode={isEdit ? ["Backspace", "Delete"] : null}
        panOnScroll
        zoomOnScroll
        minZoom={0.3}
        maxZoom={1.5}
        onNodesChange={isEdit ? handleNodesChange : onNodesChange}
        onEdgesChange={isEdit ? handleEdgesChange : onEdgesChange}
        onConnect={onConnect}
        onNodeClick={(_, node) => onSelectNode(node.id)}
        proOptions={{ hideAttribution: true }}
        fitView
      >
        <Background variant={BackgroundVariant.Dots} gap={20} size={1} color="hsl(0 0% 20%)" />
        <FitViewOnLoad topologyKey={topologyKey} />
        {isEdit ? <Controls position="bottom-left" /> : null}
        {isEdit ? <MiniMap pannable zoomable className="!bg-card" /> : null}
        <Panel position="bottom-right" className="!m-4">
          <ZoomSlider />
        </Panel>
      </ReactFlow>
    </div>
  );
}

export function WorkflowCanvas(props: WorkflowCanvasProps) {
  return (
    <ReactFlowProvider>
      <WorkflowCanvasInner {...props} />
    </ReactFlowProvider>
  );
}
