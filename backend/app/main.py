"""FastAPI application skeleton for the RiskEngine crisis command backend."""

from __future__ import annotations

from contextlib import asynccontextmanager
import json
from pathlib import Path
from typing import AsyncIterator

from fastapi import FastAPI, WebSocket, WebSocketDisconnect, status
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles
from pydantic import ValidationError

from backend.app.agents.graph import close_checkpointer, open_checkpointer
from backend.app.agents.service import (
    CrossTenantAccessError,
    IncidentConflictError,
    IncidentNotFoundError,
    get_incident_orchestrator,
)
from backend.app.config import Settings, get_settings
from backend.app.db.session import get_session_factory, reset_db_engine
from backend.app.routers.auth import router as auth_router
from backend.app.routers.warehouse import router as warehouse_router
from backend.app.routers.incidents import router as incidents_router
from backend.app.routers.routing import router as routing_router, sites_router
from backend.app.schemas.protocol import (
    HealthDiagnosticsResponse,
    HitlDecisionEvent,
    ProtocolErrorEvent,
    RISK_ENGINE_EVENT_ADAPTER,
    SessionReadyEvent,
)
from backend.app.security.auth import WebSocketAuthError, authenticate_websocket


async def _send_ws_error(
    websocket: WebSocket,
    incident_id: str,
    code: str,
    message: str,
    details: str,
) -> None:
    """Serialize and transmit a recoverable protocol ERROR frame over WebSocket."""
    err_event = ProtocolErrorEvent(
        incident_id=incident_id,
        code=code,
        message=message,
        recoverable=True,
        details=details,
    )
    await websocket.send_json(err_event.model_dump(mode="json"))


def create_app(app_settings: Settings | None = None) -> FastAPI:
    """Create and configure the RiskEngine FastAPI application instance."""
    settings = app_settings or get_settings()

    @asynccontextmanager
    async def lifespan(_app: FastAPI) -> AsyncIterator[None]:
        active = app_settings or get_settings()
        if not active.is_postgres:
            get_session_factory(active)
        await open_checkpointer(active)
        try:
            yield
        finally:
            await close_checkpointer()
            if not active.is_postgres:
                reset_db_engine()

    fastapi_app = FastAPI(
        title="RiskEngine Crisis Command API",
        version=settings.app_version,
        description=(
            "Human-supervised logistics and crisis command backend for "
            "Dubai AI Agents Championship."
        ),
        lifespan=lifespan,
    )

    fastapi_app.add_middleware(
        CORSMiddleware,
        allow_origins=settings.cors_origins,
        allow_credentials=True,
        allow_methods=["*"],
        allow_headers=["*"],
    )

    fastapi_app.include_router(auth_router)
    fastapi_app.include_router(warehouse_router)
    fastapi_app.include_router(routing_router)
    fastapi_app.include_router(sites_router)
    fastapi_app.include_router(incidents_router)

    @fastapi_app.get("/api/health", response_model=HealthDiagnosticsResponse)
    async def get_health() -> HealthDiagnosticsResponse:
        """Return service health, version, and safe secret-free LLM diagnostics."""
        active_settings = app_settings or get_settings()
        provider = active_settings.llm_provider
        if provider == "gemini":
            configured_keys = len(active_settings.resolve_gemini_api_keys())
            models = active_settings.resolve_gemini_models()
        elif provider == "ollama":
            configured_keys = 0
            models = [active_settings.ollama_model]
        elif provider == "cloud":
            configured_keys = 1 if active_settings.cloud_api_key.strip() else 0
            models = (
                [active_settings.cloud_model.strip()]
                if active_settings.cloud_model.strip()
                else []
            )
        else:
            configured_keys = 0
            models = ["mock-crisis-llm"]

        return HealthDiagnosticsResponse(
            status="ok",
            version=active_settings.app_version,
            llm_provider=provider,
            llm_configured_keys=configured_keys,
            llm_models=models,
            llm_mode_label=active_settings.llm_mode_label,
        )

    @fastapi_app.websocket("/ws/incidents/{incident_id}")
    async def incident_websocket(
        websocket: WebSocket,
        incident_id: str,
    ) -> None:
        """Authenticate WebSocket client via JWT, stream live events, guard HITL."""
        active_settings = app_settings or get_settings()
        try:
            principal = authenticate_websocket(
                websocket,
                app_settings=active_settings,
            )
        except WebSocketAuthError:
            await websocket.close(code=status.WS_1008_POLICY_VIOLATION)
            return

        orchestrator = get_incident_orchestrator()
        owner_tenant = orchestrator.get_incident_tenant(incident_id)
        if owner_tenant is not None and owner_tenant != principal.tenant_id:
            await websocket.close(code=status.WS_1008_POLICY_VIOLATION)
            return

        await orchestrator.ws_manager.connect(incident_id, websocket)

        scenario_id = orchestrator.get_site_id(incident_id) or "default"
        ready_event = SessionReadyEvent(
            incident_id=incident_id,
            scenario_id=scenario_id,
            protocol_version="1.0.0",
            llm_provider=active_settings.llm_provider,
            message=f"WebSocket session initialized for incident {incident_id}",
        )
        await websocket.send_json(ready_event.model_dump(mode="json"))

        try:
            while True:
                raw_text = await websocket.receive_text()
                try:
                    decoded = json.loads(raw_text)
                except json.JSONDecodeError as exc:
                    await _send_ws_error(
                        websocket=websocket,
                        incident_id=incident_id,
                        code="INVALID_JSON",
                        message="Malformed JSON payload received over WebSocket.",
                        details=str(exc),
                    )
                    continue

                try:
                    validated_event = RISK_ENGINE_EVENT_ADAPTER.validate_python(
                        decoded
                    )
                except ValidationError as exc:
                    await _send_ws_error(
                        websocket=websocket,
                        incident_id=incident_id,
                        code="SCHEMA_VALIDATION_ERROR",
                        message=(
                            "Invalid protocol event payload received over "
                            "WebSocket."
                        ),
                        details=str(exc),
                    )
                    continue

                if (
                    isinstance(validated_event, HitlDecisionEvent)
                    and orchestrator.has_incident(incident_id)
                ):
                    if principal.role != "COMMANDER":
                        await _send_ws_error(
                            websocket=websocket,
                            incident_id=incident_id,
                            code="FORBIDDEN_ROLE",
                            message="OBSERVER role cannot authorize HITL decisions.",
                            details=f"role={principal.role}",
                        )
                        continue

                    try:
                        await orchestrator.submit_hitl_decision(
                            incident_id=incident_id,
                            decision=validated_event.decision,
                            commander_note=validated_event.commander_note,
                            tenant_id=principal.tenant_id,
                            commander_id=principal.sub,
                        )
                    except (
                        IncidentConflictError,
                        IncidentNotFoundError,
                        CrossTenantAccessError,
                    ) as exc:
                        await _send_ws_error(
                            websocket=websocket,
                            incident_id=incident_id,
                            code="HITL_NOT_PENDING",
                            message=str(exc),
                            details=f"incident_id={incident_id}",
                        )
                    continue

                await websocket.send_json(
                    validated_event.model_dump(mode="json")
                )
        except WebSocketDisconnect:
            return
        finally:
            orchestrator.ws_manager.disconnect(incident_id, websocket)

    # Serve built Vite SPA when present so one single ngrok tunnel (port 8000)
    # serves the UI, REST /api/*, and WebSocket /ws/* on the same origin.
    dist_dir = Path(__file__).resolve().parents[2] / "dist"
    index_file = dist_dir / "index.html"
    assets_dir = dist_dir / "assets"
    favicon_file = dist_dir / "favicon.svg"
    if assets_dir.is_dir():
        fastapi_app.mount(
            "/assets",
            StaticFiles(directory=str(assets_dir)),
            name="frontend-assets",
        )
    if favicon_file.is_file():
        @fastapi_app.get("/favicon.svg", include_in_schema=False)
        async def serve_favicon() -> FileResponse:
            return FileResponse(favicon_file)
    if index_file.is_file():
        @fastapi_app.get("/", include_in_schema=False)
        async def serve_spa_root() -> FileResponse:
            return FileResponse(index_file)

    return fastapi_app


app = create_app()
