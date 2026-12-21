"""Authentication endpoint minting signed demo JWTs for local/dev evaluation."""

from __future__ import annotations

from fastapi import APIRouter, HTTPException, status

from backend.app.config import get_settings
from backend.app.db.repository import IncidentRepository
from backend.app.db.session import get_session_factory
from backend.app.schemas.security import AuthTokenResponse, DemoTokenRequest
from backend.app.security.auth import create_access_token

router = APIRouter(prefix="/api/auth", tags=["auth"])


@router.post("/demo-token", response_model=AuthTokenResponse)
async def issue_demo_token(payload: DemoTokenRequest) -> AuthTokenResponse:
    """Issue a signed HS256 JWT for local dev / judge evaluation."""
    settings = get_settings()
    if not settings.enable_demo_auth:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Demo token issuance is disabled.",
        )

    repo = IncidentRepository(get_session_factory(settings))
    repo.ensure_tenant(payload.tenant_id)

    token = create_access_token(
        sub=payload.username,
        tenant_id=payload.tenant_id,
        role=payload.role,
        app_settings=settings,
    )
    return AuthTokenResponse(
        access_token=token,
        token_type="bearer",
        role=payload.role,
        tenant_id=payload.tenant_id,
        sub=payload.username,
        expires_in_seconds=settings.jwt_expire_minutes * 60,
    )
