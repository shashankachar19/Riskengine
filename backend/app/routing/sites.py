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
    speed_bounds_kph: tuple[float, float] | None = None

    @property
    def graph_path(self) -> Path:
        """Return the offline GraphML file path for this site."""
        return GRAPHS_DIR / f"{self.site_id}.graphml"


SITE_CONFIGS: dict[str, SiteConfig] = {
    "dubai-metro-blue": SiteConfig(
        site_id="dubai-metro-blue",
        name="Dubai Metro Blue Line Corridor (Festival City / Creek / Intl City 1)",
        bbox=(55.3400, 25.1700, 55.4200, 25.2300),
        network_type="drive",
        custom_filter=None,
        default_origin=(55.35200, 25.22100),
        default_destination=(55.40500, 25.17600),
        default_hazard_point=(55.37800, 25.19200),
        speed_bounds_kph=(25.0, 80.0),
    ),
    "mine-crisis": SiteConfig(
        site_id="mine-crisis",
        name="Open-Cast Iron Ore Mine (Sandur, Ballari)",
        bbox=(76.5250, 15.0680, 76.5750, 15.1080),
        network_type="all",
        custom_filter=INDUSTRIAL_HIGHWAY_FILTER,
        default_origin=(76.5537307, 15.0928415),
        default_destination=(76.54372, 15.08170),
        default_hazard_point=(76.5390692, 15.0773305),
        speed_bounds_kph=(15.0, 38.0),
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
        speed_bounds_kph=(15.0, 34.0),
    ),
}
