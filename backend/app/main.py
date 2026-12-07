"""FastAPI application skeleton for the RiskEngine crisis command backend."""

from __future__ import annotations

import json

from fastapi import FastAPI, WebSocket, WebSocketDisconnect
from fastapi.middleware.cors import CORSMiddleware
from pydantic import ValidationError

from backend.app.config import Settings, get_settings
from backend.app.routers.routing import router as routing_router
from backend.app.schemas.protocol import (
    HealthResponse,
    ProtocolErrorEvent,
    RISK_ENGINE_EVENT_ADAPTER,
    SessionReadyEvent,
)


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

    fastapi_app = FastAPI(
        title="RiskEngine Crisis Command API",
        version=settings.app_version,
        description=(
            "Autonomous Multi-Agent Crisis Command Backend for "
            "Dubai AI Agents Championship."
        ),
    )

    fastapi_app.add_middleware(
        CORSMiddleware,
        allow_origins=settings.cors_origins,
        allow_credentials=True,
        allow_methods=["*"],
        allow_headers=["*"],
    )

    fastapi_app.include_router(routing_router)

    @fastapi_app.get("/api/health", response_model=HealthResponse)
    async def get_health() -> HealthResponse:
        """Return service health, version, and active LLM provider setting."""
        return HealthResponse(
            status="ok",
            version=settings.app_version,
            llm_provider=settings.llm_provider,
        )

    @fastapi_app.websocket("/ws/incidents/{incident_id}")
    async def incident_websocket(
        websocket: WebSocket,
        incident_id: str,
    ) -> None:
        """Accept incident WebSocket session, emit SESSION_READY, and validate frames."""
        await websocket.accept()

        ready_event = SessionReadyEvent(
            incident_id=incident_id,
            scenario_id="default",
            protocol_version="1.0.0",
            llm_provider=settings.llm_provider,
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

                await websocket.send_json(
                    validated_event.model_dump(mode="json")
                )
        except WebSocketDisconnect:
            return

    return fastapi_app


app = create_app()
