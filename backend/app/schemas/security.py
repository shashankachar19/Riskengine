"""Pydantic v2 authentication and RBAC token schemas."""

from __future__ import annotations

from typing import Literal

from pydantic import BaseModel, ConfigDict, Field

AuthRole = Literal["COMMANDER", "OBSERVER"]


class AuthenticatedUser(BaseModel):
    """Verified JWT principal attached to protected REST and WS requests."""

    model_config = ConfigDict(extra="forbid")

    warehouse_scope: str | None = None
    warehouse_staff: bool = False
    mfa: bool = False
    client_scope: str | None = None
    sub: str = Field(..., min_length=1)
    tenant_id: str = Field(..., min_length=1)
    role: AuthRole


class DemoTokenRequest(BaseModel):
    """Request body for minting a local demo/evaluation JWT token."""

    model_config = ConfigDict(extra="forbid")

    role: AuthRole = "COMMANDER"
    tenant_id: str = Field(default="tenant-dubai-dcd", min_length=1, max_length=64)
    username: str = Field(default="commander-01", min_length=1, max_length=80)


class AuthTokenResponse(BaseModel):
    """Signed JWT token payload returned by POST /api/auth/demo-token."""

    model_config = ConfigDict(extra="forbid")

    access_token: str = Field(..., min_length=1)
    token_type: Literal["bearer"] = "bearer"
    role: AuthRole
    tenant_id: str = Field(..., min_length=1)
    sub: str = Field(..., min_length=1)
    expires_in_seconds: int = Field(..., gt=0)
