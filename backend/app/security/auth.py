"""Signed HS256 JWT issuance, validation, and RBAC dependencies."""

from __future__ import annotations

from datetime import datetime, timedelta, timezone

from fastapi import Depends, HTTPException, WebSocket, status
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
import jwt
from jwt.exceptions import InvalidTokenError
from pydantic import ValidationError

from backend.app.config import Settings, get_settings
from backend.app.schemas.security import AuthenticatedUser, AuthRole

_BEARER_SCHEME = HTTPBearer(auto_error=False)


class WebSocketAuthError(PermissionError):
    """Raised when a WebSocket connection fails JWT authentication or RBAC."""


def create_access_token(
    *,
    sub: str,
    tenant_id: str,
    role: AuthRole,
    app_settings: Settings | None = None,
    warehouse_scope: str | None = None,
    expires_delta: timedelta | None = None,
) -> str:
    """Create a signed HS256 JWT carrying sub, tenant_id, and role claims."""
    cfg = app_settings or get_settings()
    now = datetime.now(timezone.utc)
    delta = expires_delta or timedelta(minutes=cfg.jwt_expire_minutes)
    payload = {
        "sub": sub,
        "tenant_id": tenant_id,
        "role": role,
        "iat": now,
        "exp": now + delta,
    }
    if warehouse_scope:
        payload["warehouse_scope"] = warehouse_scope
    encoded = jwt.encode(
        payload,
        cfg.jwt_secret_key,
        algorithm=cfg.jwt_algorithm,
    )
    return str(encoded)


def decode_access_token(
    token: str,
    app_settings: Settings | None = None,
) -> AuthenticatedUser:
    """Decode and validate an HS256 JWT into an AuthenticatedUser principal."""
    cfg = app_settings or get_settings()
    try:
        decoded = jwt.decode(
            token,
            cfg.jwt_secret_key,
            algorithms=[cfg.jwt_algorithm],
            options={"require": ["sub", "tenant_id", "role", "exp"]},
        )
        return AuthenticatedUser(
            sub=str(decoded["sub"]),
            tenant_id=str(decoded["tenant_id"]),
            role=decoded["role"],
            mfa=decoded.get("mfa") is True,
            warehouse_staff=decoded.get("warehouse_staff") is True,
            warehouse_scope=decoded.get("warehouse_scope"),
            client_scope=decoded.get("client_scope"),
        )
    except (InvalidTokenError, ValidationError, KeyError, TypeError) as exc:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid or expired authentication token.",
            headers={"WWW-Authenticate": "Bearer"},
        ) from exc


async def get_current_user(
    credentials: HTTPAuthorizationCredentials | None = Depends(_BEARER_SCHEME),
) -> AuthenticatedUser:
    """Extract and validate Bearer JWT from Authorization header."""
    if credentials is None or not credentials.credentials:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Missing authentication credentials.",
            headers={"WWW-Authenticate": "Bearer"},
        )
    return decode_access_token(credentials.credentials)


async def require_commander(
    user: AuthenticatedUser = Depends(get_current_user),
) -> AuthenticatedUser:
    """Require COMMANDER role on mutating incident control endpoints."""
    if user.role != "COMMANDER":
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="COMMANDER role is required for this operation.",
        )
    return user


def authenticate_websocket(
    websocket: WebSocket,
    app_settings: Settings | None = None,
) -> AuthenticatedUser:
    """Validate JWT from ?token= query param or Authorization Bearer header."""
    token = (websocket.query_params.get("token") or "").strip()
    if not token:
        auth_header = (websocket.headers.get("authorization") or "").strip()
        if auth_header.lower().startswith("bearer "):
            token = auth_header[7:].strip()

    if not token:
        raise WebSocketAuthError("Missing WebSocket JWT token.")

    try:
        return decode_access_token(token, app_settings=app_settings)
    except HTTPException as exc:
        raise WebSocketAuthError(str(exc.detail)) from exc
