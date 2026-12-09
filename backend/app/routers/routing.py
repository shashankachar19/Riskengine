"""FastAPI routing endpoints backed by offline OSMnx/NetworkX road graphs."""

from __future__ import annotations

from fastapi import APIRouter, HTTPException, status

from backend.app.routing.sites import SITE_CONFIGS
from backend.app.routing.solver import (
    BlockedPoint,
    RouteNotFoundError,
    UnknownSiteError,
    compute_route,
    get_site_stats,
    get_site_topology,
    invalidate_edges_near,
)
from backend.app.schemas.routing import (
    InvalidateRequest,
    InvalidateResponse,
    RouteRequest,
    RouteResponse,
    SiteSummaryResponse,
    SiteTopologyResponse,
    TopologyEdge,
    TopologyNode,
)

router = APIRouter(prefix="/api/routing", tags=["routing"])
sites_router = APIRouter(prefix="/api/sites", tags=["routing"])


@sites_router.get("/{site_id}/topology", response_model=SiteTopologyResponse)
async def get_routing_site_topology(site_id: str) -> SiteTopologyResponse:
    """Return real road nodes and deduplicated edge curves for a site."""
    try:
        topology = get_site_topology(site_id)
    except UnknownSiteError as exc:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=str(exc),
        ) from exc

    return SiteTopologyResponse(
        site_id=topology.site_id,
        bbox=topology.bbox,
        center=topology.center,
        nodes=[
            TopologyNode(id=node.id, lon=node.lon, lat=node.lat)
            for node in topology.nodes
        ],
        edges=[
            TopologyEdge(
                u=edge.u,
                v=edge.v,
                coords=list(edge.coords),
                length_m=edge.length_m,
                highway=edge.highway,
            )
            for edge in topology.edges
        ],
    )


@router.get("/sites", response_model=list[SiteSummaryResponse])
async def list_routing_sites() -> list[SiteSummaryResponse]:
    """List all 4 configured offline sites with node/edge metrics and bounds."""
    summaries: list[SiteSummaryResponse] = []
    for site_id in SITE_CONFIGS:
        stats = get_site_stats(site_id)
        summaries.append(
            SiteSummaryResponse(
                site_id=stats.site_id,
                name=stats.name,
                bbox=stats.bbox,
                node_count=stats.node_count,
                edge_count=stats.edge_count,
                main_component_nodes=stats.main_component_nodes,
                default_origin=stats.default_origin,
                default_destination=stats.default_destination,
                default_hazard_point=stats.default_hazard_point,
            )
        )
    return summaries


@router.post("/invalidate", response_model=InvalidateResponse)
async def invalidate_site_edges(
    payload: InvalidateRequest,
) -> InvalidateResponse:
    """Identify road edges passing within radius_m of a hazard point."""
    try:
        result = invalidate_edges_near(
            site_id=payload.site_id,
            lng=payload.lng,
            lat=payload.lat,
            radius_m=payload.radius_m,
        )
    except UnknownSiteError as exc:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=str(exc),
        ) from exc

    return InvalidateResponse(
        site_id=result.site_id,
        radius_m=result.radius_m,
        invalidated_edges_count=result.invalidated_edges_count,
        snapped_blockage_lnglat=result.snapped_blockage_lnglat,
        blocked_edge_ids=[
            f"{edge.u}->{edge.v}:{edge.key}"
            for edge in result.invalidated_edges
        ],
    )


@router.post("/route", response_model=RouteResponse)
async def compute_site_route(payload: RouteRequest) -> RouteResponse:
    """Compute a dynamic ground bypass or aerial fallback route offline."""
    blocked = [
        BlockedPoint(lng=pt.lng, lat=pt.lat, radius_m=pt.radius_m)
        for pt in payload.blocked_points
    ]
    try:
        result = compute_route(
            site_id=payload.site_id,
            origin_lnglat=payload.origin,
            dest_lnglat=payload.destination,
            blocked_points=blocked,
            allow_aerial_fallback=payload.allow_aerial_fallback,
            avoid_keywords=payload.avoid_keywords,
            allow_staging_contingency=payload.allow_staging_contingency,
        )
    except UnknownSiteError as exc:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=str(exc),
        ) from exc
    except RouteNotFoundError as exc:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=str(exc),
        ) from exc

    return RouteResponse(
        site_id=result.site_id,
        route_id=result.route_id,
        route_label=result.route_label,
        coordinates=result.coordinates,
        distance_km=result.distance_km,
        eta_seconds=result.eta_seconds,
        mode=result.mode,
        blocked_edges_count=result.blocked_edges_count,
        ground_reachable=result.ground_reachable,
        contingency_type=result.contingency_type,
    )
