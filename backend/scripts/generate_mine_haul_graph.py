"""Deterministic open-pit spiral haul-road GraphML & carved terrain generator for mine-crisis.

Builds an engineered, OSMnx/NetworkX-compatible MultiDiGraph strictly inside the Sandur/Ballari
open-pit benches and pit rim crest, exports `backend/app/routing/graphs/mine-crisis.graphml`,
and emits synchronized frontend topology + carved 3D haul-corridor splines into
`src/scenarios/mineTopologyFallback.ts`.
"""

from __future__ import annotations

import json
import math
import sys
from pathlib import Path
from typing import Any

import networkx as nx

EARTH_RADIUS_M = 6_371_000.0
DEG_TO_RAD = math.pi / 180.0
RAD_TO_DEG = 180.0 / math.pi

ANCHOR_LNG_LAT: tuple[float, float] = (76.5515, 15.0905)
PIT_CENTER_LNG_LAT: tuple[float, float] = (76.54372, 15.08170)
RIM_RADIUS_M = 1620.0


def haversine_m(lng1: float, lat1: float, lng2: float, lat2: float) -> float:
    phi1 = math.radians(lat1)
    phi2 = math.radians(lat2)
    dphi = math.radians(lat2 - lat1)
    dlmb = math.radians(lng2 - lng1)
    hav = math.sin(dphi / 2.0) ** 2 + math.cos(phi1) * math.cos(phi2) * math.sin(dlmb / 2.0) ** 2
    return 2.0 * EARTH_RADIUS_M * math.asin(math.sqrt(min(1.0, hav)))


def lonlat_to_xz(lon: float, lat: float) -> tuple[float, float]:
    cos_lat = math.cos(ANCHOR_LNG_LAT[1] * DEG_TO_RAD)
    x = (lon - ANCHOR_LNG_LAT[0]) * DEG_TO_RAD * EARTH_RADIUS_M * cos_lat
    z = -(lat - ANCHOR_LNG_LAT[1]) * DEG_TO_RAD * EARTH_RADIUS_M
    return x, z


def xz_to_lonlat(x: float, z: float) -> tuple[float, float]:
    cos_lat = math.cos(ANCHOR_LNG_LAT[1] * DEG_TO_RAD)
    lon = ANCHOR_LNG_LAT[0] + (x / (EARTH_RADIUS_M * cos_lat)) * RAD_TO_DEG
    lat = ANCHOR_LNG_LAT[1] - (z / EARTH_RADIUS_M) * RAD_TO_DEG
    return round(lon, 7), round(lat, 7)


PIT_CENTER_XZ = lonlat_to_xz(*PIT_CENTER_LNG_LAT)


def facet_scale(theta: float) -> float:
    return (
        1.0
        + 0.055 * math.cos(6.0 * theta - 0.55)
        + 0.028 * math.cos(10.0 * theta + 0.85)
        + 0.032 * math.sin(3.0 * theta + 0.9)
    )


def polar_to_xz(r: float, theta: float) -> tuple[float, float]:
    """Convert normalized pit contour radius `r` and angle `theta` to world `(x, z)` meters."""
    base_r = r / max(facet_scale(theta), 0.5)
    x = PIT_CENTER_XZ[0] + math.cos(theta) * base_r * 1.14
    z = PIT_CENTER_XZ[1] + math.sin(theta) * base_r * 0.92
    return x, z


def xz_to_polar_r_theta(x: float, z: float) -> tuple[float, float]:
    dx = x - PIT_CENTER_XZ[0]
    dz = z - PIT_CENTER_XZ[1]
    rx = dx / 1.14
    rz = dz / 0.92
    base_r = math.hypot(rx, rz)
    theta = math.atan2(rz, rx) if base_r > 1e-6 else 0.0
    return base_r * facet_scale(theta), theta


def lerp(a: float, b: float, t: float) -> float:
    return a + (b - a) * t


def to_visual_quarry_y(elev_m: float) -> float:
    """Map physical GraphML elevation [-84m..+88m] into deeper 3D stepped quarry relief [-196m..+144m]."""
    return -196.0 + ((elev_m - (-84.0)) / 172.0) * 340.0


def densify_corridor_points(
    pts: list[tuple[float, float, float]],
    step_m: float = 20.0,
) -> list[tuple[float, float, float]]:
    if len(pts) < 2:
        return list(pts)
    out: list[tuple[float, float, float]] = [pts[0]]
    for idx in range(len(pts) - 1):
        ax, ay, az = pts[idx]
        bx, by, bz = pts[idx + 1]
        horiz = math.hypot(bx - ax, bz - az)
        n_steps = max(1, int(math.ceil(horiz / step_m)))
        for s in range(1, n_steps + 1):
            t = s / n_steps
            out.append((lerp(ax, bx, t), lerp(ay, by, t), lerp(az, bz, t)))
    return out


def sample_curve_points(
    waypoints_xz_y: list[tuple[float, float, float]],
    step_m: float = 38.0,
) -> list[tuple[float, float, float]]:
    out: list[tuple[float, float, float]] = [waypoints_xz_y[0]]
    for idx in range(len(waypoints_xz_y) - 1):
        ax, ay, az = waypoints_xz_y[idx]
        bx, by, bz = waypoints_xz_y[idx + 1]
        horiz = math.hypot(bx - ax, bz - az)
        n_steps = max(1, int(math.ceil(horiz / step_m)))
        for s in range(1, n_steps + 1):
            t = s / n_steps
            out.append((lerp(ax, bx, t), lerp(ay, by, t), lerp(az, bz, t)))
    return out


class PitGraphBuilder:
    def __init__(self) -> None:
        self.graph = nx.MultiDiGraph(crs="EPSG:4326", simplified="True")
        self.next_node_id = 9001001
        self.next_way_id = 800001
        self.named_nodes: dict[str, int] = {}
        self.carved_corridors: list[dict[str, Any]] = []

    def add_node(self, x: float, y_elev: float, z: float, name: str | None = None) -> int:
        if name and name in self.named_nodes:
            return self.named_nodes[name]
        nid = self.next_node_id
        self.next_node_id += 1
        lon, lat = xz_to_lonlat(x, z)
        self.graph.add_node(nid, x=lon, y=lat, elev_m=round(y_elev, 2))
        if name:
            self.named_nodes[name] = nid
        return nid

    def add_corridor(
        self,
        start_nid: int,
        end_nid: int,
        samples_xz_y: list[tuple[float, float, float]],
        *,
        name: str,
        highway: str,
        speed_kph: float,
        role: str,
        half_width_m: float = 19.0,
        chunk_m: float = 130.0,
    ) -> list[int]:
        u_data = self.graph.nodes[start_nid]
        v_data = self.graph.nodes[end_nid]
        ux, uz = lonlat_to_xz(u_data["x"], u_data["y"])
        vx, vz = lonlat_to_xz(v_data["x"], v_data["y"])
        uy = float(u_data["elev_m"])
        vy = float(v_data["elev_m"])

        pts = [(ux, uy, uz)] + list(samples_xz_y) + [(vx, vy, vz)]
        cleaned: list[tuple[float, float, float]] = [pts[0]]
        for p in pts[1:]:
            if math.hypot(p[0] - cleaned[-1][0], p[2] - cleaned[-1][2]) >= 8.0:
                cleaned.append(p)
        if math.hypot(vx - cleaned[-1][0], vz - cleaned[-1][2]) < 8.0:
            cleaned[-1] = (vx, vy, vz)
        else:
            cleaned.append((vx, vy, vz))

        # Distribute corridor elevation uniformly by cumulative horizontal distance for true constant grade
        cum = [0.0]
        for i in range(len(cleaned) - 1):
            cum.append(cum[-1] + math.hypot(cleaned[i + 1][0] - cleaned[i][0], cleaned[i + 1][2] - cleaned[i][2]))
        tot = max(cum[-1], 1e-6)
        cleaned = [
            (cleaned[i][0], lerp(uy, vy, cum[i] / tot), cleaned[i][2])
            for i in range(len(cleaned))
        ]

        dense_carve = densify_corridor_points(cleaned, step_m=16.0)
        carve_half_width = round(max(half_width_m, 19.0 if role in ("ramp", "rim") else 18.0), 1)
        self.carved_corridors.append(
            {
                "name": name,
                "role": role,
                "halfWidthM": round(carve_half_width, 1),
                "points": [
                    [round(p[0], 2), round(to_visual_quarry_y(p[1]), 2), round(p[2], 2)]
                    for p in dense_carve
                ],
            }
        )

        total_len = sum(
            math.hypot(cleaned[i + 1][0] - cleaned[i][0], cleaned[i + 1][2] - cleaned[i][2])
            for i in range(len(cleaned) - 1)
        )
        n_chunks = max(1, int(round(total_len / chunk_m)))
        target_step = total_len / n_chunks

        chunk_splits = [0]
        accum = 0.0
        next_target = target_step
        for i in range(len(cleaned) - 1):
            accum += math.hypot(cleaned[i + 1][0] - cleaned[i][0], cleaned[i + 1][2] - cleaned[i][2])
            if accum >= next_target and len(chunk_splits) < n_chunks and i + 1 < len(cleaned) - 1:
                chunk_splits.append(i + 1)
                next_target += target_step
        chunk_splits.append(len(cleaned) - 1)

        node_ids = [start_nid]
        for idx in chunk_splits[1:-1]:
            px, py, pz = cleaned[idx]
            node_ids.append(self.add_node(px, py, pz))
        node_ids.append(end_nid)

        for seg_idx in range(len(chunk_splits) - 1):
            i0 = chunk_splits[seg_idx]
            i1 = chunk_splits[seg_idx + 1]
            u = node_ids[seg_idx]
            v = node_ids[seg_idx + 1]
            sub = cleaned[i0 : i1 + 1]
            lonlats = [xz_to_lonlat(p[0], p[2]) for p in sub]
            seg_len = sum(
                haversine_m(lonlats[k][0], lonlats[k][1], lonlats[k + 1][0], lonlats[k + 1][1])
                for k in range(len(lonlats) - 1)
            )
            seg_len = max(seg_len, 5.0)
            tt = max(seg_len / (speed_kph / 3.6), 0.01)

            wkt_fwd = "LINESTRING (" + ", ".join(f"{ln:.7f} {lt:.7f}" for ln, lt in lonlats) + ")"
            wkt_rev = "LINESTRING (" + ", ".join(f"{ln:.7f} {lt:.7f}" for ln, lt in reversed(lonlats)) + ")"
            way_id = self.next_way_id
            self.next_way_id += 1

            for a, b, wkt in ((u, v, wkt_fwd), (v, u, wkt_rev)):
                self.graph.add_edge(
                    a,
                    b,
                    osmid=way_id,
                    name=name,
                    highway=highway,
                    oneway=False,
                    length=round(seg_len, 2),
                    speed_kph=round(speed_kph, 1),
                    travel_time=round(tt, 3),
                    geometry=wkt,
                )

        return node_ids


def build_mine_graph() -> tuple[PitGraphBuilder, dict[str, tuple[float, float]]]:
    builder = PitGraphBuilder()

    # Medical HQ Dispatch Yard sitting cleanly on the NE Upper Pit Rim Shelf (r = 1650m, y = +88m)
    th_hq = -0.96
    x_hq, z_hq = polar_to_xz(1650.0, th_hq)
    n_hq = builder.add_node(x_hq, 88.0, z_hq, "medical_hq")

    # Rim Dispatch Portals hugging upper rim crest (r = 1490m..1600m, y = +82..+86m)
    th_n_portal = -1.10
    x_np, z_np = polar_to_xz(1490.0, th_n_portal)
    n_rim_n_portal = builder.add_node(x_np, 82.0, z_np, "rim_nw_portal")

    # North Rim Ore Crusher staging pad on North crest shelf (theta = -1.68, r = 1640m, y = +88m)
    x_cr, z_cr = polar_to_xz(1640.0, -1.68)
    n_crusher = builder.add_node(x_cr, 88.0, z_cr, "ore_crusher")

    th_east_portal = -0.25
    x_ep, z_ep = polar_to_xz(1580.0, th_east_portal)
    n_rim_e_portal = builder.add_node(x_ep, 84.0, z_ep, "rim_e_portal")

    th_south_rim = 1.65
    x_sr, z_sr = polar_to_xz(1600.0, th_south_rim)
    n_rim_s = builder.add_node(x_sr, 86.0, z_sr, "rim_south")

    th_west_rim = 3.05
    x_wr, z_wr = polar_to_xz(1600.0, th_west_rim)
    n_rim_w = builder.add_node(x_wr, 86.0, z_wr, "rim_west")

    # --- West Spiral Haul Ramp (~380° full-loop CCW wall-hugging descent HQ -> Sector 4) ---
    x_w1, z_w1 = polar_to_xz(1240.0, -2.02)
    n_west_b1 = builder.add_node(x_w1, 52.0, z_w1, "west_b1")

    x_w2, z_w2 = polar_to_xz(990.0, -3.02)
    n_west_b2 = builder.add_node(x_w2, 26.0, z_w2, "west_b2")

    x_w3, z_w3 = polar_to_xz(740.0, -4.02)
    n_west_b3 = builder.add_node(x_w3, 0.0, z_w3, "west_b3")

    x_w4, z_w4 = polar_to_xz(500.0, -5.02)
    n_west_b4 = builder.add_node(x_w4, -26.0, z_w4, "west_b4")

    x_w5, z_w5 = polar_to_xz(280.0, -5.65)
    n_west_b5 = builder.add_node(x_w5, -52.0, z_w5, "west_b5")

    x_sw, z_sw = polar_to_xz(140.0, -6.28)
    n_sump_w = builder.add_node(x_sw, -70.0, z_sw, "sump_w")

    n_s4 = builder.add_node(PIT_CENTER_XZ[0], -78.0, PIT_CENTER_XZ[1], "sector_4")

    # --- East Switchback Emergency Ramp (True zig-zag switchbacks strictly inside East-NE pit face; zero overpass overlap with West Spiral) ---
    x_e1, z_e1 = polar_to_xz(1240.0, 0.42)
    n_east_hairpin1 = builder.add_node(x_e1, 44.0, z_e1, "east_hairpin1")

    x_s1, z_s1 = polar_to_xz(1210.0, 0.16)
    n_sector1 = builder.add_node(x_s1, 42.0, z_s1, "sector_1")

    x_e2, z_e2 = polar_to_xz(980.0, -0.42)
    n_east_hairpin2 = builder.add_node(x_e2, 20.0, z_e2, "east_hairpin2")

    x_e2b, z_e2b = polar_to_xz(890.0, -0.62)
    n_east_turn2 = builder.add_node(x_e2b, 14.0, z_e2b, "east_turn2")

    x_e3, z_e3 = polar_to_xz(710.0, 0.56)
    n_east_b3 = builder.add_node(x_e3, -14.0, z_e3, "east_b3")

    x_e4, z_e4 = polar_to_xz(490.0, -0.58)
    n_east_b4 = builder.add_node(x_e4, -44.0, z_e4, "east_b4")

    x_se, z_se = polar_to_xz(195.0, -0.92)
    n_sump_e = builder.add_node(x_se, -70.0, z_se, "sump_e")

    def arc_points(
        r0: float,
        r1: float,
        th0: float,
        th1: float,
        y0: float,
        y1: float,
        n: int = 24,
    ) -> list[tuple[float, float, float]]:
        pts: list[tuple[float, float, float]] = []
        for i in range(1, n):
            t = i / n
            r = lerp(r0, r1, t)
            th = lerp(th0, th1, t)
            x, z = polar_to_xz(r, th)
            pts.append((x, lerp(y0, y1, t), z))
        return pts

    def spiral_bench_curve(
        r0: float,
        r1: float,
        th0: float,
        th1: float,
        y0: float,
        y1: float,
        n: int = 28,
    ) -> list[tuple[float, float, float]]:
        """Smooth polar bench-wall curve preserving concentric contour tangent (zero radial chords)."""
        pts: list[tuple[float, float, float]] = []
        for i in range(1, n):
            t = i / n
            rt = t * t * (3.0 - 2.0 * t)
            r = lerp(r0, r1, 0.72 * t + 0.28 * rt)
            th = lerp(th0, th1, t)
            x, z = polar_to_xz(r, th)
            pts.append((x, lerp(y0, y1, t), z))
        return pts

    # 1. Rim Dispatch Loop & North Rim Road
    builder.add_corridor(
        n_hq,
        n_rim_n_portal,
        arc_points(1650.0, 1490.0, th_hq, th_n_portal, 88.0, 82.0, 14),
        name="North Rim Haul Road",
        highway="service",
        speed_kph=34.0,
        role="rim",
        half_width_m=19.0,
        chunk_m=165.0,
    )
    builder.add_corridor(
        n_rim_n_portal,
        n_crusher,
        arc_points(1490.0, 1640.0, th_n_portal, -1.68, 82.0, 88.0, 16),
        name="North Rim Haul Road",
        highway="service",
        speed_kph=32.0,
        role="rim",
        half_width_m=19.0,
        chunk_m=195.0,
    )
    builder.add_corridor(
        n_crusher,
        n_rim_w,
        arc_points(1640.0, 1600.0, -1.68, th_west_rim - 2 * math.pi, 88.0, 86.0, 20),
        name="Rim Dispatch Loop Northwest",
        highway="service",
        speed_kph=32.0,
        role="rim",
        half_width_m=18.5,
        chunk_m=185.0,
    )
    builder.add_corridor(
        n_rim_w,
        n_rim_s,
        arc_points(1600.0, 1600.0, th_west_rim, th_south_rim, 86.0, 86.0, 18),
        name="Rim Dispatch Loop Southwest",
        highway="service",
        speed_kph=32.0,
        role="rim",
        half_width_m=18.5,
        chunk_m=185.0,
    )
    builder.add_corridor(
        n_rim_s,
        n_rim_e_portal,
        arc_points(1600.0, 1580.0, th_south_rim, th_east_portal, 86.0, 84.0, 20),
        name="Rim Dispatch Loop South",
        highway="service",
        speed_kph=32.0,
        role="rim",
        half_width_m=18.5,
        chunk_m=190.0,
    )
    builder.add_corridor(
        n_rim_e_portal,
        n_hq,
        arc_points(1580.0, 1650.0, th_east_portal, th_hq, 84.0, 88.0, 16),
        name="Rim Dispatch Loop East",
        highway="service",
        speed_kph=34.0,
        role="rim",
        half_width_m=19.0,
        chunk_m=195.0,
    )

    # 2. West Spiral Haul Ramp (~380° continuous full-loop CCW descent ~55°/bench <= 8.5% grade)
    builder.add_corridor(
        n_rim_n_portal,
        n_west_b1,
        spiral_bench_curve(1490.0, 1240.0, th_n_portal, -2.02, 82.0, 52.0, 26),
        name="West Spiral Haul Ramp",
        highway="haul_road",
        speed_kph=28.0,
        role="ramp",
        half_width_m=19.0,
        chunk_m=185.0,
    )
    builder.add_corridor(
        n_west_b1,
        n_west_b2,
        spiral_bench_curve(1240.0, 990.0, -2.02, -3.02, 52.0, 26.0, 26),
        name="West Spiral Haul Ramp",
        highway="haul_road",
        speed_kph=27.0,
        role="ramp",
        half_width_m=19.0,
        chunk_m=185.0,
    )
    builder.add_corridor(
        n_west_b2,
        n_west_b3,
        spiral_bench_curve(990.0, 740.0, -3.02, -4.02, 26.0, 0.0, 24),
        name="West Spiral Haul Ramp",
        highway="haul_road",
        speed_kph=26.0,
        role="ramp",
        half_width_m=19.0,
        chunk_m=175.0,
    )
    builder.add_corridor(
        n_west_b3,
        n_west_b4,
        spiral_bench_curve(740.0, 500.0, -4.02, -5.02, 0.0, -26.0, 22),
        name="West Spiral Haul Ramp",
        highway="haul_road",
        speed_kph=25.0,
        role="ramp",
        half_width_m=19.0,
        chunk_m=165.0,
    )
    builder.add_corridor(
        n_west_b4,
        n_west_b5,
        spiral_bench_curve(500.0, 280.0, -5.02, -5.65, -26.0, -52.0, 20),
        name="West Spiral Haul Ramp",
        highway="haul_road",
        speed_kph=24.0,
        role="ramp",
        half_width_m=19.0,
        chunk_m=155.0,
    )
    builder.add_corridor(
        n_west_b5,
        n_sump_w,
        spiral_bench_curve(280.0, 140.0, -5.65, -6.28, -52.0, -70.0, 18),
        name="West Spiral Haul Ramp",
        highway="haul_road",
        speed_kph=24.0,
        role="ramp",
        half_width_m=18.5,
        chunk_m=145.0,
    )

    # 3. East Switchback Emergency Ramp (East-NE wall zig-zag switchbacks past Sector 1, zero overlap with West Spiral)
    builder.add_corridor(
        n_rim_e_portal,
        n_east_hairpin1,
        spiral_bench_curve(1580.0, 1240.0, th_east_portal, 0.42, 84.0, 44.0, 26),
        name="East Switchback Emergency Ramp",
        highway="haul_road",
        speed_kph=25.0,
        role="ramp",
        half_width_m=19.0,
        chunk_m=185.0,
    )
    builder.add_corridor(
        n_east_hairpin1,
        n_sector1,
        arc_points(1240.0, 1210.0, 0.42, 0.16, 44.0, 42.0, 12),
        name="Sector 1 Active Bench Access",
        highway="unclassified",
        speed_kph=24.0,
        role="spur",
        half_width_m=18.0,
        chunk_m=165.0,
    )
    builder.add_corridor(
        n_east_hairpin1,
        n_east_hairpin2,
        arc_points(1240.0, 980.0, 0.42, -0.42, 44.0, 20.0, 26),
        name="East Switchback Emergency Ramp",
        highway="haul_road",
        speed_kph=24.0,
        role="ramp",
        half_width_m=19.0,
        chunk_m=185.0,
    )
    builder.add_corridor(
        n_east_hairpin2,
        n_east_turn2,
        arc_points(980.0, 890.0, -0.42, -0.62, 20.0, 14.0, 10),
        name="East Switchback Emergency Ramp",
        highway="haul_road",
        speed_kph=24.0,
        role="ramp",
        half_width_m=19.0,
        chunk_m=160.0,
    )
    builder.add_corridor(
        n_east_turn2,
        n_east_b3,
        arc_points(890.0, 710.0, -0.62, 0.56, 14.0, -14.0, 26),
        name="East Switchback Emergency Ramp",
        highway="haul_road",
        speed_kph=24.0,
        role="ramp",
        half_width_m=19.0,
        chunk_m=185.0,
    )
    builder.add_corridor(
        n_east_b3,
        n_east_b4,
        spiral_bench_curve(710.0, 490.0, 0.56, -0.58, -14.0, -44.0, 24),
        name="East Switchback Emergency Ramp",
        highway="haul_road",
        speed_kph=24.0,
        role="ramp",
        half_width_m=19.0,
        chunk_m=175.0,
    )
    builder.add_corridor(
        n_east_b4,
        n_sump_e,
        spiral_bench_curve(490.0, 195.0, -0.58, -0.92, -44.0, -70.0, 20),
        name="East Switchback Emergency Ramp",
        highway="haul_road",
        speed_kph=24.0,
        role="ramp",
        half_width_m=18.5,
        chunk_m=155.0,
    )

    # 4. Tangential Southern Bench Turnout Links (long southern perimeter loops avoiding shortcuts)
    x_b1_s, z_b1_s = polar_to_xz(1240.0, 1.85)
    n_b1_s = builder.add_node(x_b1_s, 48.0, z_b1_s, "bench_b1_south")
    builder.add_corridor(
        n_east_hairpin1,
        n_b1_s,
        arc_points(1240.0, 1240.0, 0.42, 1.85, 44.0, 48.0, 24),
        name="Bench B1 Ring",
        highway="unclassified",
        speed_kph=28.0,
        role="bench",
        half_width_m=18.0,
        chunk_m=238.0,
    )
    builder.add_corridor(
        n_b1_s,
        n_west_b1,
        arc_points(1240.0, 1240.0, 1.85, 4.263, 48.0, 52.0, 32),
        name="Bench B1 Ring",
        highway="unclassified",
        speed_kph=28.0,
        role="bench",
        half_width_m=18.0,
        chunk_m=232.0,
    )

    x_b2_s, z_b2_s = polar_to_xz(975.0, 1.65)
    n_b2_s = builder.add_node(x_b2_s, 21.0, z_b2_s, "bench_b2_south")
    builder.add_corridor(
        n_east_hairpin2,
        n_b2_s,
        arc_points(980.0, 975.0, -0.42, 1.65, 20.0, 21.0, 26),
        name="Bench B2 Haul Loop",
        highway="unclassified",
        speed_kph=26.0,
        role="bench",
        half_width_m=18.0,
        chunk_m=205.0,
    )
    builder.add_corridor(
        n_b2_s,
        n_west_b2,
        arc_points(975.0, 990.0, 1.65, 3.263, 21.0, 26.0, 24),
        name="Bench B2 Haul Loop",
        highway="unclassified",
        speed_kph=26.0,
        role="bench",
        half_width_m=18.0,
        chunk_m=222.0,
    )

    # Pit Sump Floor Tangential Entries & Opposite-Side Sump Rim Loop
    builder.add_corridor(
        n_sump_w,
        n_s4,
        arc_points(140.0, 6.0, -6.28, -6.85, -70.0, -78.0, 14),
        name="Pit Sump Loop",
        highway="service",
        speed_kph=22.0,
        role="bench",
        half_width_m=18.0,
    )
    builder.add_corridor(
        n_sump_e,
        n_s4,
        arc_points(195.0, 6.0, -0.92, -1.45, -70.0, -78.0, 14),
        name="Pit Sump Loop",
        highway="service",
        speed_kph=22.0,
        role="bench",
        half_width_m=18.0,
    )
    builder.add_corridor(
        n_sump_e,
        n_sump_w,
        arc_points(195.0, 140.0, -0.92, 0.0, -70.0, -70.0, 14),
        name="Pit Sump Loop",
        highway="service",
        speed_kph=24.0,
        role="bench",
        half_width_m=18.0,
        chunk_m=180.0,
    )

    meta = {
        "depot_lnglat": xz_to_lonlat(x_hq, z_hq),
        "sector1_lnglat": xz_to_lonlat(x_s1, z_s1),
        "crusher_lnglat": xz_to_lonlat(x_cr, z_cr),
        "hazard_lnglat": xz_to_lonlat(x_w3, z_w3),
    }
    return builder, meta


def verify_and_export() -> None:
    repo_root = Path(__file__).resolve().parents[2]
    graph_out = repo_root / "backend" / "app" / "routing" / "graphs" / "mine-crisis.graphml"
    fallback_out = repo_root / "src" / "scenarios" / "mineTopologyFallback.ts"

    builder, meta = build_mine_graph()
    nx.write_graphml(builder.graph, graph_out)

    sys.path.insert(0, str(repo_root))
    from backend.app.routing.solver import (
        BlockedPoint,
        clear_graph_cache,
        compute_route,
        get_site_topology,
        invalidate_edges_near,
    )

    clear_graph_cache()
    g = builder.graph
    depot = meta["depot_lnglat"]
    hazard = meta["hazard_lnglat"]

    max_r = 0.0
    max_grade = 0.0
    steepest: list[tuple[float, str]] = []
    for u, v, k, data in g.edges(keys=True, data=True):
        ux, uz = lonlat_to_xz(g.nodes[u]["x"], g.nodes[u]["y"])
        vx, vz = lonlat_to_xz(g.nodes[v]["x"], g.nodes[v]["y"])
        ru, _ = xz_to_polar_r_theta(ux, uz)
        rv, _ = xz_to_polar_r_theta(vx, vz)
        max_r = max(max_r, ru, rv)
        horiz = max(float(data["length"]), 1.0)
        dy = abs(float(g.nodes[v]["elev_m"]) - float(g.nodes[u]["elev_m"]))
        grade = dy / horiz
        max_grade = max(max_grade, grade)
        steepest.append((grade, str(data.get("name"))))

    steepest.sort(reverse=True)
    baseline = compute_route(
        site_id="mine-crisis",
        origin_lnglat=depot,
        dest_lnglat=PIT_CENTER_LNG_LAT,
        blocked_points=[],
        allow_aerial_fallback=False,
    )
    inv = invalidate_edges_near("mine-crisis", hazard[0], hazard[1], radius_m=95.0)
    bypass = compute_route(
        site_id="mine-crisis",
        origin_lnglat=depot,
        dest_lnglat=PIT_CENTER_LNG_LAT,
        blocked_points=[BlockedPoint(lng=hazard[0], lat=hazard[1], radius_m=95.0)],
        allow_aerial_fallback=False,
    )
    avoid_west = compute_route(
        site_id="mine-crisis",
        origin_lnglat=depot,
        dest_lnglat=PIT_CENTER_LNG_LAT,
        blocked_points=[],
        avoid_keywords=["west spiral"],
        allow_aerial_fallback=False,
    )

    topo = get_site_topology("mine-crisis")
    topo_dict = {
        "site_id": topo.site_id,
        "bbox": list(topo.bbox),
        "center": list(topo.center),
        "nodes": [{"id": n.id, "lon": n.lon, "lat": n.lat} for n in topo.nodes],
        "edges": [
            {
                "u": e.u,
                "v": e.v,
                "coords": [list(c) for c in e.coords],
                "length_m": e.length_m,
                "highway": e.highway,
            }
            for e in topo.edges
        ],
    }

    ts_content = (
        "import type { SiteTopologyResponse } from '../types/protocol';\n\n"
        "export interface EngineeredRoadCarveCorridor {\n"
        "  name: string;\n"
        "  role: 'ramp' | 'bench' | 'rim' | 'spur';\n"
        "  halfWidthM: number;\n"
        "  /** Ordered centerline `[worldX, elevM, worldZ]` meters in pit tangent space. */\n"
        "  points: ReadonlyArray<readonly [number, number, number]>;\n"
        "}\n\n"
        "/** Pre-extracted engineered open-pit spiral haul-road topology from mine-crisis.graphml for OFFLINE DRILL parity. */\n"
        f"export const MINE_TOPOLOGY_FALLBACK: SiteTopologyResponse = {json.dumps(topo_dict, separators=(',', ':'))};\n\n"
        "/** Canonical 3D carved haul-road centerlines & graded elevations synchronized cleanly with mine-crisis.graphml. */\n"
        f"export const MINE_CARVED_CORRIDORS: ReadonlyArray<EngineeredRoadCarveCorridor> = {json.dumps(builder.carved_corridors, separators=(',', ':'))};\n"
    )
    fallback_out.write_text(ts_content, encoding="utf-8")

    print("=== ENGINEERED MINE HAUL GRAPH SUMMARY ===")
    print(f"Nodes: {g.number_of_nodes()} | Directed Edges: {g.number_of_edges()} | Undirected Topology Edges: {len(topo.edges)}")
    print(f"Max Polar Radius in Graph: {max_r:.1f}m | Max Edge Grade: {max_grade * 100:.2f}% | Top 3 grades: {[(round(gr*100,2), nm) for gr, nm in steepest[:3]]}")
    print(f"Depot HQ [lng, lat]: {list(depot)} | [lat, lng]: {[depot[1], depot[0]]}")
    print(f"Sector 1 [lng, lat]: {list(meta['sector1_lnglat'])} | [lat, lng]: {[meta['sector1_lnglat'][1], meta['sector1_lnglat'][0]]}")
    print(f"Crusher  [lng, lat]: {list(meta['crusher_lnglat'])} | [lat, lng]: {[meta['crusher_lnglat'][1], meta['crusher_lnglat'][0]]}")
    print(f"Hazard   [lng, lat]: {list(hazard)} | [lat, lng]: {[hazard[1], hazard[0]]}")
    print(f"Baseline: {baseline.distance_km:.3f} km | ETA: {baseline.eta_seconds:.1f}s | {len(baseline.coordinates)} pts | names={sorted({str(g[u][v][k].get('name')) for u,v,k in baseline.edge_keys})}")
    print(f"Bypass (hazard): invalidated={inv.invalidated_edges_count} | {bypass.distance_km:.3f} km | ETA: {bypass.eta_seconds:.1f}s | {len(bypass.coordinates)} pts | names={sorted({str(g[u][v][k].get('name')) for u,v,k in bypass.edge_keys})}")
    print(f"Bypass ('avoid west spiral'): {avoid_west.distance_km:.3f} km | ETA: {avoid_west.eta_seconds:.1f}s | names={sorted({str(g[u][v][k].get('name')) for u,v,k in avoid_west.edge_keys})}")
    print(f"Offline JSON Baseline [lat,lng] len={len(baseline.coordinates)} Bypass len={len(bypass.coordinates)}")
    print("PRIMARY_LATLNGS=" + json.dumps([[round(c[1], 6), round(c[0], 6)] for c in baseline.coordinates]))
    print("ALTERNATE_LATLNGS=" + json.dumps([[round(c[1], 6), round(c[0], 6)] for c in bypass.coordinates]))


if __name__ == "__main__":
    verify_and_export()
