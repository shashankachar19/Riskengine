"""Extract offline OSM road networks (.graphml) for all RiskEngine sites.

Usage:
    backend\\.venv\\Scripts\\python -m backend.scripts.fetch_graphs --all
    backend\\.venv\\Scripts\\python -m backend.scripts.fetch_graphs --site dubai-metro-blue
"""

from __future__ import annotations

import argparse
from pathlib import Path
import sys
import time

import networkx as nx
import osmnx as ox

from backend.app.routing.sites import GRAPHS_DIR, SITE_CONFIGS, SiteConfig

MAX_GROUND_SPEED_KPH: float = 120.0

OVERPASS_ENDPOINTS: tuple[str, ...] = (
    "https://overpass-api.de/api",
    "https://overpass.kumi.systems/api",
    "https://maps.mail.ru/osm/tools/overpass/api",
)

DEFAULT_HWY_SPEEDS: dict[str, float] = {
    "motorway": 100.0,
    "motorway_link": 60.0,
    "trunk": 80.0,
    "trunk_link": 50.0,
    "primary": 60.0,
    "primary_link": 45.0,
    "secondary": 50.0,
    "secondary_link": 40.0,
    "tertiary": 40.0,
    "tertiary_link": 35.0,
    "residential": 30.0,
    "unclassified": 30.0,
    "service": 25.0,
    "track": 20.0,
    "road": 30.0,
}


def _normalize_edge_weights(graph: nx.MultiDiGraph) -> None:
    """Cap speeds to MAX_GROUND_SPEED_KPH and guarantee positive travel_time."""
    for _, _, _, data in graph.edges(keys=True, data=True):
        length_m = float(data.get("length", 1.0))
        raw_speed = float(data.get("speed_kph", 30.0))
        capped_speed = min(max(raw_speed, 5.0), MAX_GROUND_SPEED_KPH)
        data["speed_kph"] = capped_speed
        speed_mps = capped_speed / 3.6
        data["travel_time"] = max(length_m / speed_mps, 0.01)


def fetch_site_graph(site: SiteConfig, force: bool = False) -> Path:
    """Download, weight, and save an offline GraphML road network for one site."""
    GRAPHS_DIR.mkdir(parents=True, exist_ok=True)
    output_path = site.graph_path
    if not force and output_path.exists() and output_path.stat().st_size > 0:
        print(
            f"[{site.site_id}] Reusing existing {output_path.name} "
            f"({output_path.stat().st_size / 1024.0:.1f} KB)",
            flush=True,
        )
        return output_path

    ox.settings.use_cache = False
    ox.settings.log_console = False
    ox.settings.requests_timeout = 30
    ox.settings.overpass_rate_limit = False

    last_error: Exception | None = None
    graph: nx.MultiDiGraph | None = None
    for idx, endpoint in enumerate(OVERPASS_ENDPOINTS):
        ox.settings.overpass_url = endpoint
        print(
            f"[{site.site_id}] Fetching OSM network via {endpoint} "
            f"(network_type={site.network_type}, bbox={site.bbox})...",
            flush=True,
        )
        try:
            graph = ox.graph.graph_from_bbox(
                bbox=site.bbox,
                network_type=site.network_type,
                simplify=True,
                retain_all=False,
                truncate_by_edge=True,
                custom_filter=site.custom_filter,
            )
            break
        except Exception as exc:  # noqa: BLE001 - retry across Overpass mirrors
            last_error = exc
            print(
                f"[{site.site_id}] Mirror {endpoint} failed: {exc}",
                flush=True,
            )
            if idx < len(OVERPASS_ENDPOINTS) - 1:
                time.sleep(1.5)

    if graph is None:
        raise RuntimeError(
            f"All Overpass endpoints failed for site '{site.site_id}': {last_error}"
        )

    graph = ox.routing.add_edge_speeds(
        graph,
        hwy_speeds=DEFAULT_HWY_SPEEDS,
        fallback=30.0,
    )
    graph = ox.routing.add_edge_travel_times(graph)
    _normalize_edge_weights(graph)

    ox.io.save_graphml(graph, filepath=output_path)
    size_kb = output_path.stat().st_size / 1024.0
    scc_size = (
        max(len(comp) for comp in nx.strongly_connected_components(graph))
        if graph.number_of_nodes() > 0
        else 0
    )
    print(
        f"[{site.site_id}] Saved {output_path.name}: "
        f"nodes={graph.number_of_nodes()}, "
        f"edges={graph.number_of_edges()}, "
        f"largest_scc={scc_size}, "
        f"size={size_kb:.1f} KB",
        flush=True,
    )
    return output_path


def main(argv: list[str] | None = None) -> int:
    """CLI entrypoint to download offline site graphs."""
    parser = argparse.ArgumentParser(
        description="Fetch offline OpenStreetMap GraphML networks for RiskEngine."
    )
    group = parser.add_mutually_exclusive_group(required=True)
    group.add_argument(
        "--all",
        action="store_true",
        help="Fetch GraphML networks for all configured RiskEngine sites.",
    )
    group.add_argument(
        "--site",
        choices=sorted(SITE_CONFIGS.keys()),
        help="Fetch GraphML network for a single site ID.",
    )
    parser.add_argument(
        "--force",
        action="store_true",
        help="Re-download even if GraphML file already exists.",
    )
    args = parser.parse_args(argv)

    targets = (
        list(SITE_CONFIGS.values())
        if args.all
        else [SITE_CONFIGS[args.site]]
    )
    for site in targets:
        fetch_site_graph(site, force=args.force)
    return 0


if __name__ == "__main__":
    raise SystemExit(main(sys.argv[1:]))
