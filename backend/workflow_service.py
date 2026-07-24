from __future__ import annotations

import json
import re
from typing import Any
from uuid import uuid4

import path_setup  # noqa: F401

from models import CustomWorkflow
from sqlalchemy.orm import Session

from swarm.custom_graph import definition_to_topology, normalize_definition, validate_definition
from swarm.workflows import export_template_definition, list_templates


def _slugify(name: str) -> str:
    slug = re.sub(r"[^a-z0-9]+", "-", name.lower()).strip("-")
    return slug or f"workflow-{uuid4().hex[:8]}"


def _ensure_unique_id(db: Session, base_id: str) -> str:
    candidate = base_id
    suffix = 1
    while db.get(CustomWorkflow, candidate) is not None:
        candidate = f"{base_id}-{suffix}"
        suffix += 1
    return candidate


def _builtin_workflow_items() -> list[dict[str, Any]]:
    items: list[dict[str, Any]] = []
    for template in list_templates():
        definition = export_template_definition(template["id"])
        items.append(
            {
                "id": template["id"],
                "name": template["name"],
                "description": template["description"],
                "source": "builtin",
                "final_output_key": template["final_output_key"],
                "input_schema": definition["input_schema"],
                "definition": definition,
                "topology": template["topology"],
            }
        )
    return items


def _custom_to_read(workflow: CustomWorkflow) -> dict[str, Any]:
    definition = json.loads(workflow.definition)
    topology = definition_to_topology(definition)
    return {
        "id": workflow.id,
        "name": workflow.name,
        "description": workflow.description,
        "source": "custom",
        "final_output_key": definition.get("final_output_key", ""),
        "input_schema": definition.get("input_schema", []),
        "definition": definition,
        "topology": topology,
        "created_at": workflow.created_at,
        "updated_at": workflow.updated_at,
    }


def list_workflows(db: Session) -> list[dict[str, Any]]:
    builtins = _builtin_workflow_items()
    customs = [_custom_to_read(item) for item in db.query(CustomWorkflow).order_by(CustomWorkflow.updated_at.desc()).all()]
    return builtins + customs


def get_workflow(db: Session, workflow_id: str) -> dict[str, Any] | None:
    for item in _builtin_workflow_items():
        if item["id"] == workflow_id:
            return item
    custom = db.get(CustomWorkflow, workflow_id)
    if custom is None:
        return None
    return _custom_to_read(custom)


def get_custom_workflow(db: Session, workflow_id: str) -> CustomWorkflow | None:
    return db.get(CustomWorkflow, workflow_id)


def create_custom_workflow(db: Session, payload: dict[str, Any]) -> dict[str, Any]:
    definition = normalize_definition(payload["definition"])
    validate_definition(definition)
    workflow_id = payload.get("id") or _slugify(payload["name"])
    workflow_id = _ensure_unique_id(db, _slugify(workflow_id))

    workflow = CustomWorkflow(
        id=workflow_id,
        name=payload["name"],
        description=payload.get("description", ""),
        definition=json.dumps(definition),
    )
    db.add(workflow)
    db.commit()
    db.refresh(workflow)
    return _custom_to_read(workflow)


def update_custom_workflow(db: Session, workflow_id: str, payload: dict[str, Any]) -> dict[str, Any]:
    workflow = db.get(CustomWorkflow, workflow_id)
    if workflow is None:
        raise LookupError(f"Custom workflow {workflow_id!r} not found.")

    definition = normalize_definition(payload["definition"])
    validate_definition(definition)
    workflow.name = payload.get("name", workflow.name)
    workflow.description = payload.get("description", workflow.description)
    workflow.definition = json.dumps(definition)
    db.commit()
    db.refresh(workflow)
    return _custom_to_read(workflow)


def delete_custom_workflow(db: Session, workflow_id: str) -> None:
    workflow = db.get(CustomWorkflow, workflow_id)
    if workflow is None:
        raise LookupError(f"Custom workflow {workflow_id!r} not found.")
    db.delete(workflow)
    db.commit()


def duplicate_template_as_custom(db: Session, template_id: str, *, name: str | None = None) -> dict[str, Any]:
    definition = export_template_definition(template_id)
    templates = {item["id"]: item for item in list_templates()}
    template = templates[template_id]
    return create_custom_workflow(
        db,
        {
            "name": name or f"{template['name']} (copy)",
            "description": template["description"],
            "definition": definition,
        },
    )


def is_builtin_workflow(workflow_id: str) -> bool:
    return workflow_id in {item["id"] for item in list_templates()}
