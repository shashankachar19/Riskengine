"""FastAPI endpoints for incident initialization, triggering, and HITL resume."""

from __future__ import annotations

from fastapi import APIRouter, Depends, HTTPException, status

from backend.app.agents.service import (
    IncidentConflictError,
    IncidentNotFoundError,
    IncidentOrchestrator,
    get_incident_orchestrator,
)
from backend.app.routing.solver import UnknownSiteError
from backend.app.schemas.incidents import (
    CreateIncidentRequest,
    IncidentStateResponse,
    HitlDecisionRequest,
    TriggerIncidentRequest,
)

router = APIRouter(prefix="/api/incidents", tags=["incidents"])


@router.post(
    "",
    response_model=IncidentStateResponse,
    status_code=status.HTTP_201_CREATED,
)
async def create_incident(
    payload: CreateIncidentRequest,
    orchestrator: IncidentOrchestrator = Depends(get_incident_orchestrator),
) -> IncidentStateResponse:
    """Initialize a new incident session and compute primary baseline route."""
    try:
        return await orchestrator.create_incident(payload)
    except UnknownSiteError as exc:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=str(exc),
        ) from exc
    except IncidentConflictError as exc:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=str(exc),
        ) from exc


@router.post("/{incident_id}/trigger", response_model=IncidentStateResponse)
async def trigger_incident(
    incident_id: str,
    payload: TriggerIncidentRequest,
    orchestrator: IncidentOrchestrator = Depends(get_incident_orchestrator),
) -> IncidentStateResponse:
    """Run the 5-agent workflow for incident_id until HITL-409 pause."""
    try:
        return await orchestrator.trigger_incident(incident_id, payload)
    except IncidentNotFoundError as exc:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=str(exc),
        ) from exc
    except IncidentConflictError as exc:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=str(exc),
        ) from exc


@router.post("/{incident_id}/hitl", response_model=IncidentStateResponse)
async def submit_hitl(
    incident_id: str,
    payload: HitlDecisionRequest,
    orchestrator: IncidentOrchestrator = Depends(get_incident_orchestrator),
) -> IncidentStateResponse:
    """Resume checkpointed HITL-409 execution with approve or reject_replan."""
    try:
        return await orchestrator.submit_hitl_decision(
            incident_id=incident_id,
            decision=payload.decision,
            commander_note=payload.commander_note,
        )
    except IncidentNotFoundError as exc:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=str(exc),
        ) from exc
    except IncidentConflictError as exc:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=str(exc),
        ) from exc


@router.get("/{incident_id}", response_model=IncidentStateResponse)
async def get_incident_state(
    incident_id: str,
    orchestrator: IncidentOrchestrator = Depends(get_incident_orchestrator),
) -> IncidentStateResponse:
    """Fetch current status, computed routes, proposal, traces, and events."""
    try:
        return orchestrator.get_incident(incident_id)
    except IncidentNotFoundError as exc:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=str(exc),
        ) from exc
