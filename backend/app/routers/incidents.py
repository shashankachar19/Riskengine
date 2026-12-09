"""RBAC-protected FastAPI endpoints for incident lifecycle, fault injection, and audits."""

from __future__ import annotations

from fastapi import APIRouter, Depends, HTTPException, status

from backend.app.agents.service import (
    CrossTenantAccessError,
    IncidentConflictError,
    IncidentNotFoundError,
    IncidentOrchestrator,
    get_incident_orchestrator,
)
from backend.app.routing.solver import UnknownSiteError
from backend.app.schemas.incidents import (
    AuditReportResponse,
    CitizenReportRequest,
    CreateIncidentRequest,
    HitlDecisionRequest,
    IncidentStateResponse,
    InjectBlockageRequest,
    TelemetryIngestionRequest,
    TriggerIncidentRequest,
)
from backend.app.schemas.security import AuthenticatedUser
from backend.app.security.auth import get_current_user, require_commander

router = APIRouter(prefix="/api/incidents", tags=["incidents"])


def _handle_domain_error(exc: Exception) -> HTTPException:
    """Map domain exceptions cleanly into HTTP status codes without data leaks."""
    if isinstance(exc, (UnknownSiteError, IncidentNotFoundError)):
        return HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=str(exc),
        )
    if isinstance(exc, CrossTenantAccessError):
        return HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail=str(exc),
        )
    if isinstance(exc, IncidentConflictError):
        return HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=str(exc),
        )
    return HTTPException(
        status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
        detail="Unexpected orchestration error.",
    )


@router.post(
    "",
    response_model=IncidentStateResponse,
    status_code=status.HTTP_201_CREATED,
)
async def create_incident(
    payload: CreateIncidentRequest,
    user: AuthenticatedUser = Depends(require_commander),
    orchestrator: IncidentOrchestrator = Depends(get_incident_orchestrator),
) -> IncidentStateResponse:
    """Initialize a tenant-scoped incident session and baseline ground route."""
    try:
        return await orchestrator.create_incident(
            payload,
            tenant_id=user.tenant_id,
        )
    except (
        UnknownSiteError,
        IncidentNotFoundError,
        CrossTenantAccessError,
        IncidentConflictError,
    ) as exc:
        raise _handle_domain_error(exc) from exc


@router.post("/{incident_id}/trigger", response_model=IncidentStateResponse)
async def trigger_incident(
    incident_id: str,
    payload: TriggerIncidentRequest,
    user: AuthenticatedUser = Depends(require_commander),
    orchestrator: IncidentOrchestrator = Depends(get_incident_orchestrator),
) -> IncidentStateResponse:
    """Run the 5-agent workflow for incident_id until HITL-409 pause."""
    try:
        return await orchestrator.trigger_incident(
            incident_id,
            payload,
            tenant_id=user.tenant_id,
        )
    except (
        IncidentNotFoundError,
        CrossTenantAccessError,
        IncidentConflictError,
    ) as exc:
        raise _handle_domain_error(exc) from exc


@router.post("/{incident_id}/hitl", response_model=IncidentStateResponse)
async def submit_hitl(
    incident_id: str,
    payload: HitlDecisionRequest,
    user: AuthenticatedUser = Depends(require_commander),
    orchestrator: IncidentOrchestrator = Depends(get_incident_orchestrator),
) -> IncidentStateResponse:
    """Resume checkpointed HITL-409 execution with approve or reject_replan."""
    try:
        return await orchestrator.submit_hitl_decision(
            incident_id=incident_id,
            decision=payload.decision,
            commander_note=payload.commander_note,
            tenant_id=user.tenant_id,
            commander_id=user.sub,
        )
    except (
        IncidentNotFoundError,
        CrossTenantAccessError,
        IncidentConflictError,
    ) as exc:
        raise _handle_domain_error(exc) from exc


@router.post("/{incident_id}/telemetry", response_model=IncidentStateResponse)
async def ingest_telemetry(
    incident_id: str,
    payload: TelemetryIngestionRequest,
    user: AuthenticatedUser = Depends(require_commander),
    orchestrator: IncidentOrchestrator = Depends(get_incident_orchestrator),
) -> IncidentStateResponse:
    """Persist sensor reading and trigger LangGraph automatically on breach."""
    try:
        return await orchestrator.ingest_telemetry(
            incident_id,
            payload,
            tenant_id=user.tenant_id,
        )
    except (
        IncidentNotFoundError,
        CrossTenantAccessError,
        IncidentConflictError,
    ) as exc:
        raise _handle_domain_error(exc) from exc


@router.post("/{incident_id}/inject-blockage", response_model=IncidentStateResponse)
async def inject_blockage(
    incident_id: str,
    payload: InjectBlockageRequest,
    user: AuthenticatedUser = Depends(require_commander),
    orchestrator: IncidentOrchestrator = Depends(get_incident_orchestrator),
) -> IncidentStateResponse:
    """Inject arbitrary clicked road hazard, recompute bypass, pause at HITL-409."""
    try:
        return await orchestrator.inject_blockage(
            incident_id,
            payload,
            tenant_id=user.tenant_id,
        )
    except (
        IncidentNotFoundError,
        CrossTenantAccessError,
        IncidentConflictError,
    ) as exc:
        raise _handle_domain_error(exc) from exc


@router.post("/{incident_id}/citizen-reports", response_model=IncidentStateResponse)
async def submit_citizen_report(
    incident_id: str,
    payload: CitizenReportRequest,
    user: AuthenticatedUser = Depends(require_commander),
    orchestrator: IncidentOrchestrator = Depends(get_incident_orchestrator),
) -> IncidentStateResponse:
    """Submit PII-redacted citizen/operator obstruction report and evaluate corridor impact."""
    try:
        return await orchestrator.submit_citizen_report(
            incident_id,
            payload,
            tenant_id=user.tenant_id,
        )
    except (
        IncidentNotFoundError,
        CrossTenantAccessError,
        IncidentConflictError,
    ) as exc:
        raise _handle_domain_error(exc) from exc


@router.get("/{incident_id}", response_model=IncidentStateResponse)
async def get_incident_state(
    incident_id: str,
    user: AuthenticatedUser = Depends(get_current_user),
    orchestrator: IncidentOrchestrator = Depends(get_incident_orchestrator),
) -> IncidentStateResponse:
    """Fetch current status, computed routes, proposal, traces, and events."""
    try:
        return orchestrator.get_incident(
            incident_id,
            tenant_id=user.tenant_id,
        )
    except (
        IncidentNotFoundError,
        CrossTenantAccessError,
    ) as exc:
        raise _handle_domain_error(exc) from exc


@router.get("/{incident_id}/audit", response_model=AuditReportResponse)
async def get_incident_audit(
    incident_id: str,
    user: AuthenticatedUser = Depends(get_current_user),
    orchestrator: IncidentOrchestrator = Depends(get_incident_orchestrator),
) -> AuditReportResponse:
    """Fetch persisted database audit bundle scoped to caller's tenant."""
    try:
        return orchestrator.get_audit_report(
            incident_id,
            tenant_id=user.tenant_id,
        )
    except (
        IncidentNotFoundError,
        CrossTenantAccessError,
    ) as exc:
        raise _handle_domain_error(exc) from exc
