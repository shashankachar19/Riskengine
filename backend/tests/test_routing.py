"""Offline unit and FastAPI integration tests for Module 1 geospatial routing."""

from __future__ import annotations

import math

import pytest

from fastapi.testclient import TestClient

from backend.app.main import app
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


def test_api_routing_sites_lists_all_four_offline_graphs() -> None:
    """Verify GET /api/routing/sites returns all 4 sites with node/edge metrics."""
    client = TestClient(app)
    response = client.get("/api/routing/sites")
    assert response.status_code == 200
    data = response.json()
    assert len(data) == 4
    by_id = {item["site_id"]: item for item in data}
    assert set(by_id.keys()) == {
        "mine-crisis",
        "flood-response",
        "metro-collapse",
        "dubai-metro-blue",
    }
    for item in data:
        assert item["node_count"] > 0
        assert item["edge_count"] > 0
        assert len(item["bbox"]) == 4


def test_api_routing_invalidate_and_route_bypass_end_to_end() -> None:
    """Verify POST /api/routing/invalidate and POST /api/routing/route offline."""
    client = TestClient(app)
    dubai = SITE_CONFIGS["dubai-metro-blue"]

    baseline_resp = client.post(
        "/api/routing/route",
        json={
            "site_id": "dubai-metro-blue",
            "origin": list(dubai.default_origin),
            "destination": list(dubai.default_destination),
            "blocked_points": [],
            "allow_aerial_fallback": False,
        },
    )
    assert baseline_resp.status_code == 200
    baseline_data = baseline_resp.json()
    assert baseline_data["mode"] == "ground"
    assert baseline_data["ground_reachable"] is True
    assert len(baseline_data["coordinates"]) >= 5

    mid_coord = baseline_data["coordinates"][len(baseline_data["coordinates"]) // 2]
    inv_resp = client.post(
        "/api/routing/invalidate",
        json={
            "site_id": "dubai-metro-blue",
            "lng": mid_coord[0],
            "lat": mid_coord[1],
            "radius_m": 60.0,
        },
    )
    assert inv_resp.status_code == 200
    inv_data = inv_resp.json()
    assert inv_data["invalidated_edges_count"] >= 1
    assert len(inv_data["blocked_edge_ids"]) == inv_data["invalidated_edges_count"]

    bypass_resp = client.post(
        "/api/routing/route",
        json={
            "site_id": "dubai-metro-blue",
            "origin": list(dubai.default_origin),
            "destination": list(dubai.default_destination),
            "blocked_points": [
                {"lng": mid_coord[0], "lat": mid_coord[1], "radius_m": 60.0}
            ],
            "allow_aerial_fallback": True,
        },
    )
    assert bypass_resp.status_code == 200
    bypass_data = bypass_resp.json()
    assert bypass_data["mode"] == "ground"
    assert bypass_data["ground_reachable"] is True
    assert bypass_data["blocked_edges_count"] >= 1
    assert bypass_data["coordinates"] != baseline_data["coordinates"]


def test_api_routing_aerial_fallback_409_and_404_errors() -> None:
    """Verify multimodal aerial fallback and 404/409 error responses via TestClient."""
    client = TestClient(app)
    flood = SITE_CONFIGS["flood-response"]

    baseline_resp = client.post(
        "/api/routing/route",
        json={
            "site_id": "flood-response",
            "origin": list(flood.default_origin),
            "destination": list(flood.default_destination),
        },
    )
    mid = baseline_resp.json()["coordinates"][
        len(baseline_resp.json()["coordinates"]) // 2
    ]

    aerial_resp = client.post(
        "/api/routing/route",
        json={
            "site_id": "flood-response",
            "origin": list(flood.default_origin),
            "destination": list(flood.default_destination),
            "blocked_points": [
                {"lng": mid[0], "lat": mid[1], "radius_m": 500.0}
            ],
            "allow_aerial_fallback": True,
        },
    )
    assert aerial_resp.status_code == 200
    aerial_data = aerial_resp.json()
    assert aerial_data["mode"] == "aerial"
    assert aerial_data["ground_reachable"] is False

    conflict_resp = client.post(
        "/api/routing/route",
        json={
            "site_id": "flood-response",
            "origin": list(flood.default_origin),
            "destination": list(flood.default_destination),
            "blocked_points": [
                {"lng": mid[0], "lat": mid[1], "radius_m": 500.0}
            ],
            "allow_aerial_fallback": False,
        },
    )
    assert conflict_resp.status_code == 409

    missing_site_resp = client.post(
        "/api/routing/invalidate",
        json={
            "site_id": "unknown-site",
            "lng": 55.35,
            "lat": 25.22,
            "radius_m": 50.0,
        },
    )
    assert missing_site_resp.status_code == 404

