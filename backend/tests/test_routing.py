"""Offline unit and FastAPI integration tests for Module 1 geospatial routing."""

from __future__ import annotations

import math

import pytest

from backend.app.routing.sites import SITE_CONFIGS
from backend.app.routing.solver import (
    BlockedPoint,
    RouteNotFoundError,
    UnknownSiteError,
    clear_graph_cache,
    compute_route,
    invalidate_edges_near,
    load_site_graph,
)


def _haversine_m(lng1: float, lat1: float, lng2: float, lat2: float) -> float:
    """Return great-circle Haversine distance in meters between [lng, lat] pts."""
    radius_m = 6371000.0
    phi1 = math.radians(lat1)
    phi2 = math.radians(lat2)
    dphi = math.radians(lat2 - lat1)
    dlmb = math.radians(lng2 - lng1)
    a = (
        math.sin(dphi / 2.0) ** 2
        + math.cos(phi1) * math.cos(phi2) * math.sin(dlmb / 2.0) ** 2
    )
    return 2.0 * radius_m * math.asin(math.sqrt(min(1.0, a)))


def test_load_site_graph_caches_without_mutation_and_rejects_unknown_site() -> None:
    """Verify in-memory graph caching and UnknownSiteError on missing sites."""
    clear_graph_cache()
    g1 = load_site_graph("mine-crisis")
    g2 = load_site_graph("mine-crisis")
    assert g1 is g2
    assert g1.number_of_nodes() > 0
    assert g1.number_of_edges() > 0

    with pytest.raises(UnknownSiteError):
        load_site_graph("nonexistent-site")


@pytest.mark.parametrize(
    "site_id",
    ["mine-crisis", "flood-response", "metro-collapse", "dubai-metro-blue"],
)
def test_compute_ground_route_succeeds_offline_for_all_four_sites(
    site_id: str,
) -> None:
    """Verify valid multi-waypoint [lng, lat] ground routes across all 4 sites."""
    site = SITE_CONFIGS[site_id]
    west, south, east, north = site.bbox

    result = compute_route(
        site_id=site_id,
        origin_lnglat=site.default_origin,
        dest_lnglat=site.default_destination,
        blocked_points=[],
        allow_aerial_fallback=False,
    )

    assert result.mode == "ground"
    assert result.ground_reachable is True
    assert result.blocked_edges_count == 0
    assert result.distance_km > 0.1
    assert result.eta_seconds > 5.0
    assert len(result.coordinates) >= 3

    for lng, lat in result.coordinates:
        assert (west - 0.02) <= lng <= (east + 0.02)
        assert (south - 0.02) <= lat <= (north + 0.02)


@pytest.mark.parametrize(
    "site_id",
    ["metro-collapse", "dubai-metro-blue", "mine-crisis"],
)
def test_midpoint_blockage_produces_distinct_alternate_ground_route(
    site_id: str,
) -> None:
    """Blocking a primary corridor midpoint forces an alternate ground bypass."""
    site = SITE_CONFIGS[site_id]
    base_graph = load_site_graph(site_id)
    initial_edge_count = base_graph.number_of_edges()

    baseline = compute_route(
        site_id=site_id,
        origin_lnglat=site.default_origin,
        dest_lnglat=site.default_destination,
        blocked_points=[],
        allow_aerial_fallback=False,
    )
    assert baseline.mode == "ground"
    assert len(baseline.coordinates) >= 5

    mid_idx = len(baseline.coordinates) // 2
    block_lng, block_lat = baseline.coordinates[mid_idx]
    invalidation = invalidate_edges_near(
        site_id=site_id,
        lng=block_lng,
        lat=block_lat,
        radius_m=60.0,
    )
    assert invalidation.invalidated_edges_count >= 1

    bypass = compute_route(
        site_id=site_id,
        origin_lnglat=site.default_origin,
        dest_lnglat=site.default_destination,
        blocked_points=[
            BlockedPoint(lng=block_lng, lat=block_lat, radius_m=60.0)
        ],
        allow_aerial_fallback=True,
    )

    assert bypass.mode == "ground"
    assert bypass.ground_reachable is True
    assert bypass.blocked_edges_count >= 1
    assert bypass.coordinates != baseline.coordinates
    # Ensure cached base graph remained completely untouched.
    assert base_graph.number_of_edges() == initial_edge_count

    # Verify no point along the computed bypass stays right at the blocked spot
    # while snapped blockage coordinates remain valid GeoJSON bounds.
    snapped_lng, snapped_lat = invalidation.snapped_blockage_lnglat
    assert -180.0 <= snapped_lng <= 180.0
    assert -90.0 <= snapped_lat <= 90.0
    min_dist_to_block = min(
        _haversine_m(lng, lat, block_lng, block_lat)
        for lng, lat in bypass.coordinates
    )
    assert min_dist_to_block > 15.0


def test_severed_bottleneck_triggers_aerial_fallback_and_raises_when_disabled() -> None:
    """Severing origin egress on flood valley triggers ~180 km/h aerial fallback."""
    site = SITE_CONFIGS["flood-response"]
    baseline = compute_route(
        site_id="flood-response",
        origin_lnglat=site.default_origin,
        dest_lnglat=site.default_destination,
        blocked_points=[],
        allow_aerial_fallback=False,
    )
    mid_lng, mid_lat = baseline.coordinates[len(baseline.coordinates) // 2]

    # Wide radius across valley road bottleneck cuts all ground connectivity.
    severe_blockage = [BlockedPoint(lng=mid_lng, lat=mid_lat, radius_m=500.0)]

    aerial = compute_route(
        site_id="flood-response",
        origin_lnglat=site.default_origin,
        dest_lnglat=site.default_destination,
        blocked_points=severe_blockage,
        allow_aerial_fallback=True,
    )

    assert aerial.mode == "aerial"
    assert aerial.ground_reachable is False
    assert aerial.blocked_edges_count >= 1
    assert aerial.coordinates[0] == site.default_origin
    assert aerial.coordinates[-1] == site.default_destination
    assert len(aerial.coordinates) >= 3

    expected_km = (
        _haversine_m(
            site.default_origin[0],
            site.default_origin[1],
            site.default_destination[0],
            site.default_destination[1],
        )
        / 1000.0
    )
    assert aerial.distance_km == pytest.approx(expected_km, rel=0.02)
    expected_eta_s = (expected_km * 1000.0) / (180.0 / 3.6)
    assert aerial.eta_seconds == pytest.approx(expected_eta_s, rel=0.02)

    with pytest.raises(RouteNotFoundError):
        compute_route(
            site_id="flood-response",
            origin_lnglat=site.default_origin,
            dest_lnglat=site.default_destination,
            blocked_points=severe_blockage,
            allow_aerial_fallback=False,
        )
