"""Canonical site bounding boxes and GeoJSON [lng, lat] anchors."""

from __future__ import annotations

from dataclasses import dataclass
from pathlib import Path

from backend.app.schemas.protocol import GeoJsonLngLat

GRAPHS_DIR: Path = Path(__file__).resolve().parent / "graphs"

# Captures drivable + haul/service/track/unclassified ways while excluding
# pedestrian-only footpaths, steps, and cycleways for lean GraphML exports.
INDUSTRIAL_HIGHWAY_FILTER: str = (
    '["highway"~"^(motorway|motorway_link|trunk|trunk_link|primary|'
    "primary_link|secondary|secondary_link|tertiary|tertiary_link|"
    'unclassified|residential|service|track|road)$"]'
)


@dataclass(frozen=True, slots=True)
class SiteConfig:
    """Geospatial configuration for an operational RiskEngine site."""

    site_id: str
    name: str
    bbox: tuple[float, float, float, float]  # (west, south, east, north)
    network_type: str
    custom_filter: str | None
    default_origin: GeoJsonLngLat
    default_destination: GeoJsonLngLat
    default_hazard_point: GeoJsonLngLat

    @property
    def graph_path(self) -> Path:
        """Return the offline GraphML file path for this site."""
        return GRAPHS_DIR / f"{self.site_id}.graphml"


SITE_CONFIGS: dict[str, SiteConfig] = {
    "mine-crisis": SiteConfig(
        site_id="mine-crisis",
        name="Open-Cast Iron Ore Mine (Sandur, Ballari)",
        bbox=(76.5200, 15.0600, 76.5900, 15.1150),
        network_type="all",
        custom_filter=INDUSTRIAL_HIGHWAY_FILTER,
        default_origin=(76.55904, 15.09923),
        default_destination=(76.54372, 15.08170),
        default_hazard_point=(76.54970, 15.08999),
    ),
    "flood-response": SiteConfig(
        site_id="flood-response",
        name="Teesta Dam Glacial Flood (Chungthang, North Sikkim)",
        bbox=(88.6150, 27.5850, 88.6700, 27.6300),
        network_type="all",
        custom_filter=INDUSTRIAL_HIGHWAY_FILTER,
        default_origin=(88.64808, 27.61411),
        default_destination=(88.64498, 27.60202),
        default_hazard_point=(88.64839, 27.60638),
    ),
    "metro-collapse": SiteConfig(
        site_id="metro-collapse",
        name="Namma Metro Pink Line (Dairy Circle, Bengaluru)",
        bbox=(77.5750, 12.9180, 77.6200, 12.9580),
        network_type="drive",
        custom_filter=None,
        default_origin=(77.60581, 12.94405),
        default_destination=(77.59542, 12.93234),
        default_hazard_point=(77.60085, 12.93173),
    ),
    "dubai-metro-blue": SiteConfig(
        site_id="dubai-metro-blue",
        name="Dubai Metro Blue Line Corridor (Festival City / Creek / Intl City 1)",
        bbox=(55.3400, 25.1700, 55.4200, 25.2300),
        network_type="drive",
        custom_filter=None,
        default_origin=(55.35200, 25.22100),
        default_destination=(55.40500, 25.17600),
        default_hazard_point=(55.37800, 25.19200),
    ),
}
