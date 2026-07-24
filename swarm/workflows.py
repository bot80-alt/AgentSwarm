"""Built-in workflow templates for the swarm framework."""

from __future__ import annotations

from typing import Any

from swarm.graph import Node, WorkflowGraph
from swarm.models_catalog import DEFAULT_MODEL

MARKETING_LAUNCH_TEMPLATE_ID = "marketing_launch"
DEVELOPER_COMPETITION_TEMPLATE_ID = "developer_competition"
CAPABILITY_SHOWCASE_TEMPLATE_ID = "capability_showcase"


def _marketing_node_defs() -> list[dict[str, Any]]:
    return [
        {
            "id": "market_researcher",
            "name": "Market Researcher",
            "persona": (
                "You are a senior market research analyst specializing in consumer "
                "health and sustainability products. Produce concise, data-informed insights."
            ),
            "task": (
                "Research the market opportunity for '{product}' targeting "
                "{target_audience}. Cover market size signals, trends, and buyer motivations."
            ),
            "dependencies": [],
            "input_keys": [],
            "output_key": "market_research",
            "tools": ["filesystem", "web_search", "trend_analysis"],
            "model": DEFAULT_MODEL,
            "execution_mode": "parallel",
        },
        {
            "id": "competitor_analyst",
            "name": "Competitor Analyst",
            "persona": (
                "You are a competitive intelligence specialist. Map competitor positioning, "
                "pricing, and differentiation gaps with actionable clarity."
            ),
            "task": (
                "Analyze top competitors for '{product}'. Identify positioning gaps "
                "and opportunities versus {target_audience} needs."
            ),
            "dependencies": [],
            "input_keys": [],
            "output_key": "competitor_analysis",
            "tools": ["web_search", "comparison_matrix"],
            "model": DEFAULT_MODEL,
            "execution_mode": "parallel",
        },
        {
            "id": "report_synthesizer",
            "name": "Report Synthesizer",
            "persona": (
                "You are a strategy consultant who synthesizes research into executive-ready "
                "briefs. Merge upstream inputs without losing nuance."
            ),
            "task": (
                "Synthesize market research and competitor analysis into a unified launch "
                "strategy brief for '{product}'."
            ),
            "dependencies": ["market_researcher", "competitor_analyst"],
            "input_keys": ["market_research", "competitor_analysis"],
            "output_key": "strategy_brief",
            "tools": ["summarization"],
            "model": DEFAULT_MODEL,
            "execution_mode": "serial",
        },
        {
            "id": "copywriter",
            "name": "Copywriter",
            "persona": (
                "You are an award-winning marketing copywriter. Write compelling, "
                "conversion-focused copy grounded in strategy — never generic fluff."
            ),
            "task": (
                "Using the strategy brief, write final launch marketing copy for '{product}': "
                "headline, subheadline, 3 bullet benefits, and a CTA. Brand voice: {brand_voice}."
            ),
            "dependencies": ["report_synthesizer"],
            "input_keys": ["strategy_brief"],
            "output_key": "marketing_copy",
            "tools": ["brand_voice"],
            "model": DEFAULT_MODEL,
            "execution_mode": "serial",
        },
    ]


def _interpolate(text: str, context: dict[str, str]) -> str:
    try:
        return text.format(**context)
    except KeyError:
        return text


def _build_node(defn: dict[str, Any], context: dict[str, str]) -> Node:
    return Node(
        id=defn["id"],
        name=defn["name"],
        persona=defn["persona"],
        task=_interpolate(defn["task"], context),
        dependencies=defn["dependencies"],
        input_keys=defn["input_keys"],
        output_key=defn["output_key"],
        tools=defn["tools"],
        model=defn.get("model", DEFAULT_MODEL),
        execution_mode=defn.get("execution_mode", "parallel"),
    )


def apply_node_overrides(graph: WorkflowGraph, overrides: list[dict[str, Any]]) -> WorkflowGraph:
    override_map = {item["node_id"]: item for item in overrides}
    updated = WorkflowGraph(name=graph.name)
    for node_id, node in graph.nodes.items():
        patch = override_map.get(node_id, {})
        updated.add_node(
            node.model_copy(
                update={
                    key: patch[key]
                    for key in ("task", "persona", "model", "execution_mode", "tools")
                    if key in patch and patch[key] is not None
                }
            )
        )
    updated.validate()
    return updated


def build_marketing_workflow(
    *,
    product: str,
    target_audience: str,
    brand_voice: str = "optimistic, science-backed, eco-conscious",
    node_overrides: list[dict[str, Any]] | None = None,
) -> WorkflowGraph:
    context = {
        "product": product,
        "target_audience": target_audience,
        "brand_voice": brand_voice,
    }
    graph = WorkflowGraph(name="marketing_launch")
    for defn in _marketing_node_defs():
        graph.add_node(_build_node(defn, context))

    if node_overrides:
        graph = apply_node_overrides(graph, node_overrides)
    graph.validate()
    return graph


def graph_topology(graph: WorkflowGraph) -> dict[str, Any]:
    layers = graph.topological_layers()
    return {
        "name": graph.name,
        "layers": layers,
        "nodes": [
            {
                "id": node.id,
                "name": node.name,
                "dependencies": node.dependencies,
                "output_key": node.output_key,
                "tools": node.tools,
                "persona": node.persona,
                "task": node.task,
                "model": node.model or DEFAULT_MODEL,
                "execution_mode": node.execution_mode,
            }
            for node in graph.nodes.values()
        ],
        "edges": [
            {"from": dep_id, "to": node.id}
            for node in graph.nodes.values()
            for dep_id in node.dependencies
        ],
    }


def _developer_competition_node_defs() -> list[dict[str, Any]]:
    return [
        {
            "id": "proposal_writer",
            "name": "Proposal Writer",
            "persona": (
                "You are a senior proposal writer. Produce structured, persuasive deliverables "
                "for client RFPs."
            ),
            "task": (
                "Solve the client task for '{product}'. Deliverable must satisfy: "
                "{success_criteria}"
            ),
            "dependencies": [],
            "input_keys": [],
            "output_key": "proposal_writer_output",
            "tools": ["casper"],
            "model": DEFAULT_MODEL,
            "execution_mode": "parallel",
        },
        {
            "id": "support_triage",
            "name": "Support Triage Specialist",
            "persona": (
                "You are a support triage specialist who turns messy requests into clear, "
                "actionable solutions."
            ),
            "task": (
                "Solve the client task for '{product}'. Deliverable must satisfy: "
                "{success_criteria}"
            ),
            "dependencies": [],
            "input_keys": [],
            "output_key": "support_triage_output",
            "tools": ["casper"],
            "model": DEFAULT_MODEL,
            "execution_mode": "parallel",
        },
        {
            "id": "competition_judge",
            "name": "Competition Judge",
            "persona": (
                "You are an impartial judge for a developer agent competition. Compare submissions "
                "and pick the best answer against the success criteria."
            ),
            "task": (
                "Review all competing agent outputs and select the winning submission for "
                "'{product}'. Criteria: {success_criteria}"
            ),
            "dependencies": ["proposal_writer", "support_triage"],
            "input_keys": ["proposal_writer_output", "support_triage_output"],
            "output_key": "competition_winner",
            "tools": [],
            "model": DEFAULT_MODEL,
            "execution_mode": "serial",
        },
    ]


def build_developer_competition_workflow(
    *,
    product: str,
    success_criteria: str,
    node_overrides: list[dict[str, Any]] | None = None,
) -> WorkflowGraph:
    context = {
        "product": product,
        "success_criteria": success_criteria,
        "target_audience": "competition entrants",
        "brand_voice": "professional",
    }
    graph = WorkflowGraph(name="developer_competition")
    for defn in _developer_competition_node_defs():
        graph.add_node(_build_node(defn, context))

    if node_overrides:
        graph = apply_node_overrides(graph, node_overrides)
    graph.validate()
    return graph


def _capability_showcase_node_defs() -> list[dict[str, Any]]:
    return [
        {
            "id": "brief_librarian",
            "name": "Brief Librarian",
            "persona": (
                "You are a product briefing specialist. Use filesystem tools to read local "
                "workspace documents and extract accurate, citation-backed facts — never invent "
                "file contents."
            ),
            "task": (
                "Using MCP filesystem tools, list the workspace and read product_brief.md and "
                "brand_guidelines.md. Summarize the launch facts for '{product}' targeting "
                "{target_audience}: ICP, value props, launch goals, and brand constraints. "
                "Quote key phrases from the files."
            ),
            "dependencies": [],
            "input_keys": [],
            "output_key": "product_briefing",
            "tools": ["filesystem"],
            "model": DEFAULT_MODEL,
            "execution_mode": "parallel",
        },
        {
            "id": "competitive_intel",
            "name": "Competitive Intel",
            "persona": (
                "You are a competitive intelligence analyst. Ground every claim in workspace "
                "files you actually read via filesystem tools."
            ),
            "task": (
                "Using MCP filesystem tools, read competitor_notes.md. Map the competitive "
                "landscape for '{product}': rivals, positioning gaps, and opportunities versus "
                "{target_audience}. Cite specifics from the file."
            ),
            "dependencies": [],
            "input_keys": [],
            "output_key": "competitive_intel",
            "tools": ["filesystem"],
            "model": DEFAULT_MODEL,
            "execution_mode": "parallel",
        },
        {
            "id": "casper_network_scout",
            "name": "Casper Network Scout",
            "persona": (
                "You are a Casper network analyst. Use Casper MCP tools for live on-chain "
                "context. Prefer GetNetworkStatus and related read tools; be explicit about "
                "what you verified versus what you inferred."
            ),
            "task": (
                "Gather live Casper network context relevant to launching '{product}'. Use "
                "Casper MCP tools (e.g. GetNetworkStatus). Optionally read casper_context.md "
                "only if filesystem tools are available — otherwise rely on Casper tools. "
                "Report network health signals and how they strengthen or constrain the pitch "
                "for {target_audience}."
            ),
            "dependencies": [],
            "input_keys": [],
            "output_key": "casper_network_context",
            "tools": ["casper"],
            "model": DEFAULT_MODEL,
            "execution_mode": "parallel",
        },
        {
            "id": "war_room_synthesizer",
            "name": "War Room Synthesizer",
            "persona": (
                "You are a launch war-room strategist. Merge product briefing, competitive "
                "intel, and on-chain context into one executive-ready strategy without losing "
                "nuance or inventing unsupported claims."
            ),
            "task": (
                "Synthesize product_briefing, competitive_intel, and casper_network_context "
                "into a unified launch strategy for '{product}'. Include positioning, proof "
                "points, risks, and messaging pillars. Brand voice: {brand_voice}."
            ),
            "dependencies": [
                "brief_librarian",
                "competitive_intel",
                "casper_network_scout",
            ],
            "input_keys": [
                "product_briefing",
                "competitive_intel",
                "casper_network_context",
            ],
            "output_key": "war_room_strategy",
            "tools": [],
            "model": DEFAULT_MODEL,
            "execution_mode": "serial",
        },
        {
            "id": "pitch_strategist_alpha",
            "name": "Pitch Strategist Alpha",
            "persona": (
                "You are a brand-faithful pitch writer. Prefer claims grounded in local brand "
                "guidelines and the war-room strategy. Use filesystem tools to re-check "
                "brand_guidelines.md when needed."
            ),
            "task": (
                "Using the war_room_strategy (and brand_guidelines.md via filesystem if needed), "
                "write competing launch pitch A for '{product}': headline, subheadline, 4 benefit "
                "bullets, proof section, and CTA. Voice: {brand_voice}. Emphasize brand fidelity "
                "and clarity for {target_audience}."
            ),
            "dependencies": ["war_room_synthesizer"],
            "input_keys": ["war_room_strategy"],
            "output_key": "pitch_alpha",
            "tools": ["filesystem"],
            "model": DEFAULT_MODEL,
            "execution_mode": "parallel",
        },
        {
            "id": "pitch_strategist_beta",
            "name": "Pitch Strategist Beta",
            "persona": (
                "You are an on-chain narrative pitch writer. Lead with Casper/network proof "
                "points and tokenomics credibility. Use Casper MCP tools to refresh network "
                "facts when helpful."
            ),
            "task": (
                "Using the war_room_strategy and Casper MCP tools as needed, write competing "
                "launch pitch B for '{product}': headline, subheadline, 4 benefit bullets, "
                "on-chain proof section, and CTA. Voice: {brand_voice}. Emphasize network "
                "credibility and DePIN/tokenomics for {target_audience}."
            ),
            "dependencies": ["war_room_synthesizer"],
            "input_keys": ["war_room_strategy"],
            "output_key": "pitch_beta",
            "tools": ["casper"],
            "model": DEFAULT_MODEL,
            "execution_mode": "parallel",
        },
        {
            "id": "launch_judge",
            "name": "Launch Judge",
            "persona": (
                "You are an impartial launch judge. Score competing pitches on brand fidelity, "
                "audience fit, evidence quality, and conversion potential. Pick one winner and "
                "produce the final launch package."
            ),
            "task": (
                "Compare pitch_alpha and pitch_beta for '{product}'. Score each (0-10) on brand "
                "fidelity, audience fit for {target_audience}, evidence quality, and CTA strength. "
                "Select the winner, explain why, then emit the final launch package: winning "
                "pitch (edited lightly if needed), runner-up notes, and next actions. "
                "Brand voice: {brand_voice}."
            ),
            "dependencies": ["pitch_strategist_alpha", "pitch_strategist_beta"],
            "input_keys": ["pitch_alpha", "pitch_beta"],
            "output_key": "launch_package",
            "tools": [],
            "model": DEFAULT_MODEL,
            "execution_mode": "serial",
        },
    ]


def build_capability_showcase_workflow(
    *,
    product: str,
    target_audience: str,
    brand_voice: str = "precise, credible, non-hype",
    node_overrides: list[dict[str, Any]] | None = None,
) -> WorkflowGraph:
    context = {
        "product": product,
        "target_audience": target_audience,
        "brand_voice": brand_voice,
    }
    graph = WorkflowGraph(name="capability_showcase")
    for defn in _capability_showcase_node_defs():
        graph.add_node(_build_node(defn, context))

    if node_overrides:
        graph = apply_node_overrides(graph, node_overrides)
    graph.validate()
    return graph


def list_templates() -> list[dict[str, Any]]:
    sample = build_marketing_workflow(
        product="Your Product",
        target_audience="your target audience",
    )
    topology = graph_topology(sample)
    competition_sample = build_developer_competition_workflow(
        product="Client RFP task",
        success_criteria="Clear, actionable deliverable with acceptance criteria met",
    )
    competition_topology = graph_topology(competition_sample)
    showcase_sample = build_capability_showcase_workflow(
        product="Aurora Mesh DePIN Tracker",
        target_audience="Web3 builders and DePIN investors",
    )
    showcase_topology = graph_topology(showcase_sample)
    return [
        {
            "id": MARKETING_LAUNCH_TEMPLATE_ID,
            "name": "Marketing Launch Pipeline",
            "description": (
                "Four-node DAG: parallel market research and competitor analysis, "
                "strategy synthesis, then final copywriting."
            ),
            "default_product": "EcoBlend Smart Water Bottle",
            "default_target_audience": "health-conscious urban professionals aged 25-40",
            "default_brand_voice": "optimistic, science-backed, eco-conscious",
            "final_output_key": "marketing_copy",
            "topology": topology,
        },
        {
            "id": DEVELOPER_COMPETITION_TEMPLATE_ID,
            "name": "Developer Agent Competition",
            "description": (
                "Parallel developer agents compete on the same task; a judge node picks "
                "the winning submission."
            ),
            "default_product": "Build a REST API health-check endpoint",
            "default_target_audience": "competition entrants",
            "default_brand_voice": "professional, precise",
            "final_output_key": "competition_winner",
            "topology": competition_topology,
        },
        {
            "id": CAPABILITY_SHOWCASE_TEMPLATE_ID,
            "name": "Full-Stack Capability Showcase",
            "description": (
                "Seven-node stress test: parallel filesystem + Casper scouts, war-room "
                "synthesis, competing pitch agents, then a launch judge."
            ),
            "default_product": "Aurora Mesh DePIN Tracker",
            "default_target_audience": "Web3 builders and DePIN investors",
            "default_brand_voice": "precise, credible, non-hype",
            "final_output_key": "launch_package",
            "topology": showcase_topology,
        },
    ]


def resolve_template(
    template_id: str,
    *,
    product: str,
    target_audience: str,
    brand_voice: str,
    node_overrides: list[dict[str, Any]] | None = None,
) -> tuple[WorkflowGraph, dict[str, Any]]:
    if template_id == MARKETING_LAUNCH_TEMPLATE_ID:
        graph = build_marketing_workflow(
            product=product,
            target_audience=target_audience,
            brand_voice=brand_voice,
            node_overrides=node_overrides,
        )
        context = {
            "product": product,
            "target_audience": target_audience,
            "brand_voice": brand_voice,
        }
        return graph, context
    if template_id == DEVELOPER_COMPETITION_TEMPLATE_ID:
        graph = build_developer_competition_workflow(
            product=product,
            success_criteria=brand_voice,
            node_overrides=node_overrides,
        )
        context = {
            "product": product,
            "target_audience": target_audience,
            "brand_voice": brand_voice,
            "success_criteria": brand_voice,
        }
        return graph, context
    if template_id == CAPABILITY_SHOWCASE_TEMPLATE_ID:
        graph = build_capability_showcase_workflow(
            product=product,
            target_audience=target_audience,
            brand_voice=brand_voice,
            node_overrides=node_overrides,
        )
        context = {
            "product": product,
            "target_audience": target_audience,
            "brand_voice": brand_voice,
        }
        return graph, context
    raise ValueError(f"Unknown workflow template: {template_id!r}")


def export_template_definition(template_id: str) -> dict[str, Any]:
    """Export an un-interpolated workflow definition suitable for custom workflow storage."""
    templates = {item["id"]: item for item in list_templates()}
    template = templates.get(template_id)
    if template is None:
        raise ValueError(f"Unknown workflow template: {template_id!r}")

    if template_id == MARKETING_LAUNCH_TEMPLATE_ID:
        node_defs = _marketing_node_defs()
    elif template_id == DEVELOPER_COMPETITION_TEMPLATE_ID:
        node_defs = _developer_competition_node_defs()
    elif template_id == CAPABILITY_SHOWCASE_TEMPLATE_ID:
        node_defs = _capability_showcase_node_defs()
    else:
        raise ValueError(f"Unknown workflow template: {template_id!r}")

    edges = [
        {"from": dep_id, "to": node["id"]}
        for node in node_defs
        for dep_id in node.get("dependencies", [])
    ]
    return {
        "name": template["name"],
        "nodes": node_defs,
        "edges": edges,
        "input_schema": [
            {
                "key": "product",
                "label": "Product",
                "default": template["default_product"],
                "required": True,
            },
            {
                "key": "target_audience",
                "label": "Target audience",
                "default": template["default_target_audience"],
                "required": True,
            },
            {
                "key": "brand_voice",
                "label": "Brand voice",
                "default": template["default_brand_voice"],
                "required": True,
            },
        ],
        "final_output_key": template["final_output_key"],
        "default_mcp_workspace": None,
    }
