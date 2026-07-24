from __future__ import annotations

import json
import os
from datetime import UTC, datetime
from typing import Any

import path_setup  # noqa: F401

from sqlalchemy.orm import Session, joinedload

from models import CustomWorkflow, WorkflowNodeRun, WorkflowNodeStatus, WorkflowRun, WorkflowRunStatus
from mcp_service import deserialize_tools, get_mcp_status, serialize_tools
from swarm.custom_graph import build_graph_from_definition, normalize_definition
from swarm.engine import WorkflowEngine, WorkflowEvent
from swarm.models_catalog import AVAILABLE_MODELS
from swarm.workflows import _interpolate, export_template_definition, list_templates, resolve_template



PLACEHOLDER_KEYS = {"", "your_openai_api_key_here", "sk-placeholder"}


def mcp_status(workspace: str | None = None) -> dict[str, Any]:
    return get_mcp_status(workspace)


def llm_mode() -> str:
    api_key = os.getenv("OPENAI_API_KEY", "").strip()
    if api_key in PLACEHOLDER_KEYS:
        return "mock"
    return "openai"


def get_models() -> list[dict[str, str]]:
    return AVAILABLE_MODELS


def get_templates() -> list[dict[str, Any]]:
    return list_templates()


def _node_overrides_from_payload(nodes: list[dict[str, Any]]) -> list[dict[str, Any]]:
    return [
        {
            "node_id": node["node_id"],
            "task": node["task"],
            "persona": node["persona"],
            "model": node["model"],
            "execution_mode": node["execution_mode"],
            "tools": node.get("tools") or [],
        }
        for node in nodes
    ]


def _get_run_or_raise(db: Session, run_id: int) -> WorkflowRun:
    run = (
        db.query(WorkflowRun)
        .options(joinedload(WorkflowRun.node_runs))
        .filter(WorkflowRun.id == run_id)
        .first()
    )
    if run is None:
        raise LookupError(f"Workflow run {run_id} not found.")
    return run


def _merge_run_context(payload: dict[str, Any]) -> dict[str, str]:
    inputs = dict(payload.get("inputs") or {})
    for key in ("product", "target_audience", "brand_voice"):
        value = payload.get(key)
        if value is not None and str(value).strip():
            inputs.setdefault(key, str(value))
    # Ensure legacy keys exist for builtin templates
    product = inputs.get("product") or payload.get("product") or "Untitled"
    target_audience = inputs.get("target_audience") or payload.get("target_audience") or ""
    brand_voice = inputs.get("brand_voice") or payload.get("brand_voice") or ""
    inputs["product"] = product
    inputs["target_audience"] = target_audience
    inputs["brand_voice"] = brand_voice
    if "success_criteria" not in inputs and brand_voice:
        inputs["success_criteria"] = brand_voice
    return {str(k): str(v) for k, v in inputs.items()}


def _load_definition_for_run(db: Session, payload: dict[str, Any]) -> tuple[str, str, dict[str, Any]]:
    """Return (workflow_id, template_id_label, definition)."""
    if payload.get("definition"):
        definition = normalize_definition(payload["definition"])
        workflow_id = payload.get("workflow_id") or payload.get("template_id") or "draft"
        return workflow_id, workflow_id, definition

    workflow_id = payload.get("workflow_id") or payload.get("template_id")
    if not workflow_id:
        raise ValueError("Provide workflow_id, template_id, or definition.")

    custom = db.get(CustomWorkflow, workflow_id)
    if custom is not None:
        return workflow_id, workflow_id, json.loads(custom.definition)

    builtin_ids = {item["id"] for item in list_templates()}
    if workflow_id in builtin_ids:
        return workflow_id, workflow_id, export_template_definition(workflow_id)

    raise ValueError(f"Unknown workflow: {workflow_id!r}")


def create_workflow_run(db: Session, payload: dict[str, Any]) -> WorkflowRun:
    workflow_id, template_id, definition = _load_definition_for_run(db, payload)
    context = _merge_run_context(payload)
    node_overrides = _node_overrides_from_payload(payload.get("nodes") or [])
    for override in node_overrides:
        if "task" in override:
            override["task"] = _interpolate(override["task"], context)
        if "persona" in override:
            override["persona"] = _interpolate(override["persona"], context)

    graph = build_graph_from_definition(
        definition,
        context,
        node_overrides=node_overrides or None,
    )

    # Apply per-run overrides that may re-interpolate? Overrides already have final task text.
    # If overrides empty and we used definition, tasks already interpolated.

    run = WorkflowRun(
        template_id=template_id,
        workflow_id=workflow_id,
        product=context.get("product", "Untitled"),
        target_audience=context.get("target_audience", ""),
        brand_voice=context.get("brand_voice", ""),
        mcp_workspace=payload.get("mcp_workspace") or definition.get("default_mcp_workspace"),
        inputs_json=json.dumps(context),
        definition_snapshot=json.dumps(definition),
        status=WorkflowRunStatus.PENDING,
    )
    db.add(run)
    db.flush()

    for node in graph.nodes.values():
        db.add(
            WorkflowNodeRun(
                workflow_run_id=run.id,
                node_id=node.id,
                node_name=node.name,
                output_key=node.output_key,
                task=node.task,
                persona=node.persona,
                configured_model=node.model or "gpt-4o-mini",
                configured_tools=serialize_tools(node.tools),
                execution_mode=node.execution_mode,
                status=WorkflowNodeStatus.PENDING,
            )
        )

    db.commit()
    db.refresh(run)
    return _get_run_or_raise(db, run.id)


def _rebuild_graph_for_execution(run: WorkflowRun):
    context: dict[str, Any] = {}
    try:
        context = json.loads(run.inputs_json or "{}")
    except json.JSONDecodeError:
        context = {
            "product": run.product,
            "target_audience": run.target_audience,
            "brand_voice": run.brand_voice,
        }

    stored_overrides = [
        {
            "node_id": node_run.node_id,
            "task": node_run.task,
            "persona": node_run.persona,
            "model": node_run.configured_model,
            "execution_mode": node_run.execution_mode,
            "tools": deserialize_tools(node_run.configured_tools),
        }
        for node_run in run.node_runs
    ]

    if run.definition_snapshot:
        definition = json.loads(run.definition_snapshot)
        graph = build_graph_from_definition(
            definition,
            {str(k): str(v) for k, v in context.items()},
            node_overrides=stored_overrides,
        )
        final_key = definition.get("final_output_key")
    else:
        graph, context = resolve_template(
            run.template_id,
            product=run.product,
            target_audience=run.target_audience,
            brand_voice=run.brand_voice,
            node_overrides=stored_overrides,
        )
        templates = {item["id"]: item for item in list_templates()}
        final_key = templates.get(run.template_id, {}).get("final_output_key")

    if run.mcp_workspace:
        context["mcp_workspace"] = run.mcp_workspace

    return graph, context, final_key


async def execute_workflow_run(run_id: int, db_factory) -> None:
    db = db_factory()
    try:
        run = _get_run_or_raise(db, run_id)
        run.status = WorkflowRunStatus.RUNNING
        db.commit()

        graph, context, final_key = _rebuild_graph_for_execution(run)

        async def on_event(event: WorkflowEvent) -> None:
            session = db_factory()
            try:
                if event.type == "batch_started":
                    now = datetime.now(UTC)
                    for node_id in event.node_ids:
                        node_run = (
                            session.query(WorkflowNodeRun)
                            .filter(
                                WorkflowNodeRun.workflow_run_id == run_id,
                                WorkflowNodeRun.node_id == node_id,
                            )
                            .first()
                        )
                        if node_run is not None:
                            node_run.status = WorkflowNodeStatus.RUNNING
                            node_run.started_at = now
                    session.commit()
                    return

                if event.type == "node_skipped" and event.node_id is not None:
                    node_run = (
                        session.query(WorkflowNodeRun)
                        .filter(
                            WorkflowNodeRun.workflow_run_id == run_id,
                            WorkflowNodeRun.node_id == event.node_id,
                        )
                        .first()
                    )
                    if node_run is not None:
                        node_run.status = WorkflowNodeStatus.SKIPPED
                        if event.result is not None:
                            node_run.content = event.result.content or event.result.reason
                            node_run.model = event.result.model
                            node_run.used_mock = event.result.used_mock
                        node_run.finished_at = datetime.now(UTC)
                    session.commit()
                    return

                if event.type == "node_finished" and event.result is not None:
                    node_run = (
                        session.query(WorkflowNodeRun)
                        .filter(
                            WorkflowNodeRun.workflow_run_id == run_id,
                            WorkflowNodeRun.node_id == event.node_id,
                        )
                        .first()
                    )
                    if node_run is not None:
                        if event.result.continue_workflow:
                            node_run.status = WorkflowNodeStatus.COMPLETED
                        else:
                            node_run.status = WorkflowNodeStatus.REJECTED
                        node_run.content = event.result.content
                        if event.result.reason and not event.result.continue_workflow:
                            node_run.content = (
                                f"{event.result.content}\n\n[Rejected] {event.result.reason}"
                                if event.result.content
                                else f"[Rejected] {event.result.reason}"
                            )
                        node_run.model = event.result.model
                        node_run.used_mock = event.result.used_mock
                        node_run.finished_at = datetime.now(UTC)
                    session.commit()
            finally:
                session.close()

        engine = WorkflowEngine()
        result = await engine.run(graph, global_context=context, on_event=on_event, quiet=True)

        session = db_factory()
        try:
            completed_run = _get_run_or_raise(session, run_id)
            completed_run.status = WorkflowRunStatus.COMPLETED
            completed_run.elapsed_seconds = result.elapsed_seconds

            resolved_key = final_key or "marketing_copy"
            final_result = result.outputs_by_key.get(resolved_key)
            if final_result is None and result.outputs_by_key:
                # Fall back to last completed node output
                last_key = list(result.outputs_by_key.keys())[-1]
                final_result = result.outputs_by_key[last_key]
                resolved_key = last_key
            if final_result is not None:
                completed_run.final_output_key = resolved_key
                completed_run.final_output_content = final_result.content

            session.commit()
        finally:
            session.close()
    except Exception as exc:
        session = db_factory()
        try:
            failed_run = session.get(WorkflowRun, run_id)
            if failed_run is not None:
                failed_run.status = WorkflowRunStatus.FAILED
                failed_run.error_message = str(exc)
                session.commit()
        finally:
            session.close()
        raise
    finally:
        db.close()


def get_workflow_run(db: Session, run_id: int) -> WorkflowRun:
    return _get_run_or_raise(db, run_id)


def list_workflow_runs(db: Session, limit: int = 20) -> list[WorkflowRun]:
    return (
        db.query(WorkflowRun)
        .order_by(WorkflowRun.id.desc())
        .limit(limit)
        .all()
    )
