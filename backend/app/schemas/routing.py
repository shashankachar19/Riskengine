"""Pydantic v2 request and response schemas for the geospatial routing API."""

from __future__ import annotations

from pydantic import BaseModel, ConfigDict, Field

from backend.app.schemas.protocol import ContingencyType, GeoJsonLngLat, RouteMode


class SiteSummaryResponse(BaseModel):
    """Metadata summary for one offline geospatial road graph."""

    model_config = ConfigDict(extra="forbid")

    site_id: str = Field(..., min_length=1)
    name: str = Field(..., min_length=1)
    bbox: tuple[float, float, float, float]
    node_count: int = Field(..., ge=0)
    edge_count: int = Field(..., ge=0)
    main_component_nodes: int = Field(..., ge=0)
    default_origin: GeoJsonLngLat
    default_destination: GeoJsonLngLat
    default_hazard_point: GeoJsonLngLat


class InvalidateRequest(BaseModel):
    """Request payload to query and invalidate road edges near [lng, lat]."""

    model_config = ConfigDict(extra="forbid")

    site_id: str = Field(..., min_length=1)
    lng: float = Field(..., ge=-180.0, le=180.0)
    lat: float = Field(..., ge=-90.0, le=90.0)
    radius_m: float = Field(default=75.0, ge=0.0, le=5000.0)


class InvalidateResponse(BaseModel):
    """Response payload reporting invalidated edges and snapped hazard point."""

    model_config = ConfigDict(extra="forbid")

    site_id: str = Field(..., min_length=1)
    radius_m: float = Field(..., ge=0.0)
    invalidated_edges_count: int = Field(..., ge=0)
    snapped_blockage_lnglat: GeoJsonLngLat
    blocked_edge_ids: list[str]


class BlockedPointRequest(BaseModel):
    """Hazard point exclusion specification in GeoJSON [lng, lat] order."""

    model_config = ConfigDict(extra="forbid")

    lng: float = Field(..., ge=-180.0, le=180.0)
    lat: float = Field(..., ge=-90.0, le=90.0)
    radius_m: float = Field(default=75.0, ge=0.0, le=5000.0)


class RouteRequest(BaseModel):
    """Request payload to compute an offline ground or aerial rescue route."""

    model_config = ConfigDict(extra="forbid")

    site_id: str = Field(..., min_length=1)
    origin: GeoJsonLngLat
    destination: GeoJsonLngLat
    blocked_points: list[BlockedPointRequest] = Field(default_factory=list)
    allow_aerial_fallback: bool = True
    avoid_keywords: list[str] = Field(default_factory=list)
    allow_staging_contingency: bool = False


class RouteResponse(BaseModel):
    """Resolved route aligned with Module 0 RouteComputedEvent coordinates."""

    model_config = ConfigDict(extra="forbid")

    site_id: str = Field(..., min_length=1)
    route_id: str = Field(..., min_length=1)
    route_label: str = Field(..., min_length=1)
    coordinates: list[GeoJsonLngLat] = Field(..., min_length=1)
    distance_km: float = Field(..., ge=0.0)
    eta_seconds: float = Field(..., ge=0.0)
    mode: RouteMode
    blocked_edges_count: int = Field(..., ge=0)
    ground_reachable: bool
    contingency_type: ContingencyType = "none"


class TopologyNode(BaseModel):
    """Single graph vertex in GeoJSON longitude/latitude order."""

    model_config = ConfigDict(extra="forbid")

    id: str = Field(..., min_length=1)
    lon: float = Field(..., ge=-180.0, le=180.0)
    lat: float = Field(..., ge=-90.0, le=90.0)


class TopologyEdge(BaseModel):
    """Deduplicated road segment with curved polyline geometry for 3D rendering."""

    model_config = ConfigDict(extra="forbid")

    u: str = Field(..., min_length=1)
    v: str = Field(..., min_length=1)
    coords: list[GeoJsonLngLat] = Field(..., min_length=2)
    length_m: float = Field(..., gt=0.0)
    highway: str = Field(..., min_length=1)


class SiteTopologyResponse(BaseModel):
    """Cleaned road topology payload returned by GET /api/sites/{site_id}/topology."""

    model_config = ConfigDict(extra="forbid")

    site_id: str = Field(..., min_length=1)
    bbox: tuple[float, float, float, float]
    center: GeoJsonLngLat
    nodes: list[TopologyNode]
    edges: list[TopologyEdge]
