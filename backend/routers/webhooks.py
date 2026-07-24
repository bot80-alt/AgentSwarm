"""GitHub webhook endpoints for issue-gated swarm runs."""

from __future__ import annotations

import os
from typing import Any

from fastapi import APIRouter, BackgroundTasks, Depends, Header, Request
from sqlalchemy.orm import Session

from ai_service import triage_issue
from database import SessionLocal
from swarm_service import create_workflow_run, execute_workflow_run

router = APIRouter(prefix="/webhooks", tags=["webhooks"])

AGENT_READY_LABEL = "agent-ready"
ISSUE_ACTIONS = {"opened", "labeled"}


def get_db():
    db = SessionLocal()
    try:
        yield db
    finally:
        db.close()


def _extract_label_names(issue: dict[str, Any]) -> list[str]:
    labels = issue.get("labels") or []
    names: list[str] = []
    for label in labels:
        if isinstance(label, str):
            names.append(label)
        elif isinstance(label, dict) and label.get("name"):
            names.append(str(label["name"]))
    return names


def _has_agent_ready_label(labels: list[str]) -> bool:
    return any(name.lower() == AGENT_READY_LABEL for name in labels)


def _default_workflow_payload(title: str, body: str, labels: list[str]) -> dict[str, Any]:
    workflow_id = os.getenv("GITHUB_WEBHOOK_WORKFLOW_ID", "capability_showcase")
    product = title.strip() or "GitHub issue"
    audience = "GitHub issue reporters"
    brand_voice = (body or "").strip() or "Clear, actionable, engineering-focused."
    return {
        "workflow_id": workflow_id,
        "template_id": workflow_id,
        "product": product,
        "target_audience": audience,
        "brand_voice": brand_voice,
        "inputs": {
            "product": product,
            "target_audience": audience,
            "brand_voice": brand_voice,
            "issue_title": title,
            "issue_body": body or "",
            "issue_labels": ", ".join(labels),
        },
    }


@router.post("/github")
async def github_webhook(
    request: Request,
    background_tasks: BackgroundTasks,
    db: Session = Depends(get_db),
    x_github_event: str | None = Header(default=None, alias="X-GitHub-Event"),
) -> dict[str, Any]:
    """
    Gatekeep DAG workflow runs behind GitHub issue events labeled ``agent-ready``.

    Flow: issue opened/labeled → require ``agent-ready`` → LLM triage → create run.
    """
    payload = await request.json()
    event_name = (x_github_event or "").strip().lower()

    # Also accept payloads that omit the header but include issue action fields.
    action = str(payload.get("action") or "").strip().lower()
    is_issue_event = event_name in {"", "issues"} and "issue" in payload

    if not is_issue_event or action not in ISSUE_ACTIONS:
        return {"status": "ignored", "detail": "Not an issues opened/labeled event."}

    issue = payload.get("issue") or {}
    title = str(issue.get("title") or "")
    body = str(issue.get("body") or "")
    labels = _extract_label_names(issue)

    if not _has_agent_ready_label(labels):
        return {"status": "ignored"}

    triage = await triage_issue(title, body)
    if not triage.get("is_ready"):
        return {
            "status": "rejected",
            "reason": str(triage.get("reason") or "Issue failed pre-flight triage."),
        }

    try:
        run = create_workflow_run(db, _default_workflow_payload(title, body, labels))
    except ValueError as exc:
        return {"status": "error", "reason": str(exc)}

    background_tasks.add_task(execute_workflow_run, run.id, SessionLocal)
    return {
        "status": "accepted",
        "run_id": run.id,
        "workflow_id": run.workflow_id,
        "reason": str(triage.get("reason") or "Issue passed pre-flight triage."),
    }
