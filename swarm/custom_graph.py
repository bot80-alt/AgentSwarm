"""Build workflow graphs from JSON definitions."""

from __future__ import annotations

from typing import Any

from swarm.graph import Node, WorkflowGraph
from swarm.models_catalog import DEFAULT_MODEL
from swarm.workflows import _interpolate, apply_node_overrides, graph_topology

BUILTIN_INPUT_SCHEMA: list[dict[str, Any]] = [
    {"key": "product", "label": "Product", "default": "", "required": True},
    {"key": "target_audience", "label": "Target audience", "default": "", "required": True},
    {"key": "brand_voice", "label": "Brand voice", "default": "", "required": True},
]


def derive_dependencies_from_edges(
    edges: list[dict[str, Any]],
    node_ids: set[str],
) -> dict[str, list[str]]:
    deps: dict[str, list[str]] = {node_id: [] for node_id in node_ids}
    for edge in edges:
        from_id = edge.get("from") or edge.get("from_node")
        to_id = edge.get("to")
        if not from_id or not to_id or to_id not in deps or from_id not in node_ids:
            continue
        if from_id not in deps[to_id]:
            deps[to_id].append(from_id)
    return deps


def derive_input_keys(nodes: list[dict[str, Any]], node_map: dict[str, dict[str, Any]]) -> None:
    for node in nodes:
        if node.get("input_keys"):
            continue
        deps = node.get("dependencies", [])
        node["input_keys"] = [
            node_map[dep]["output_key"] for dep in deps if dep in node_map
        ]


def normalize_definition(definition: dict[str, Any]) -> dict[str, Any]:
    """Derive dependencies and input_keys from edges when missing."""
    normalized = dict(definition)
    nodes = [dict(node) for node in normalized.get("nodes", [])]
    edges = list(normalized.get("edges", []))
    node_ids = {node["id"] for node in nodes}

    if not node_ids:
        raise ValueError("Workflow definition must include at least one node.")

    deps_map = derive_dependencies_from_edges(edges, node_ids)
    node_map = {node["id"]: node for node in nodes}

    for node in nodes:
        if not node.get("dependencies"):
            node["dependencies"] = deps_map.get(node["id"], [])

    derive_input_keys(nodes, node_map)

    if not edges:
        edges = [
            {"from": dep_id, "to": node["id"]}
            for node in nodes
            for dep_id in node.get("dependencies", [])
        ]

    normalized["nodes"] = nodes
    normalized["edges"] = edges
    return normalized


def validate_definition(definition: dict[str, Any]) -> None:
    normalized = normalize_definition(definition)
    final_key = normalized.get("final_output_key")
    if not final_key:
        raise ValueError("Workflow definition must set final_output_key.")
    output_keys = {node["output_key"] for node in normalized["nodes"]}
    if final_key not in output_keys:
        raise ValueError(
            f"final_output_key {final_key!r} does not match any node output_key."
        )
    build_graph_from_definition(normalized, {})


def build_graph_from_definition(
    definition: dict[str, Any],
    context: dict[str, str],
    *,
    node_overrides: list[dict[str, Any]] | None = None,
) -> WorkflowGraph:
    normalized = normalize_definition(definition)
    graph = WorkflowGraph(name=normalized.get("name", "custom_workflow"))

    for defn in normalized["nodes"]:
        graph.add_node(
            Node(
                id=defn["id"],
                name=defn["name"],
                persona=_interpolate(defn.get("persona", ""), context),
                task=_interpolate(defn.get("task", ""), context),
                dependencies=defn.get("dependencies", []),
                input_keys=defn.get("input_keys", []),
                output_key=defn["output_key"],
                tools=defn.get("tools", []),
                model=defn.get("model", DEFAULT_MODEL),
                execution_mode=defn.get("execution_mode", "parallel"),
            )
        )

    if node_overrides:
        graph = apply_node_overrides(graph, node_overrides)
    graph.validate()
    return graph


def definition_to_topology(
    definition: dict[str, Any],
    context: dict[str, str] | None = None,
) -> dict[str, Any]:
    graph = build_graph_from_definition(definition, context or {})
    return graph_topology(graph)
