import type { GeoJsonLngLat } from '../types/protocol';

/**
 * Leaflet coordinate tuple ordered as `[lat, lng]`.
 */
export type LeafletLatLng = [lat: number, lng: number];

/** Validate longitude in [-180, 180] and latitude in [-90, 90]. */
function validateCoordinates(lng: number, lat: number): void {
  if (!Number.isFinite(lng) || !Number.isFinite(lat)) {
    throw new RangeError('Coordinates must be finite numbers.');
  }
  if (lng < -180 || lng > 180) {
    throw new RangeError(`Longitude ${lng} out of bounds [-180, 180].`);
  }
  if (lat < -90 || lat > 90) {
    throw new RangeError(`Latitude ${lat} out of bounds [-90, 90].`);
  }
}

/**
 * Validate and convert a GeoJSON `[lng, lat]` tuple into a Leaflet `[lat, lng]` tuple.
 */
export function geoJsonToLeaflet(coord: GeoJsonLngLat): LeafletLatLng {
  const [lng, lat] = coord;
  validateCoordinates(lng, lat);
  return [lat, lng];
}

/**
 * Validate and convert a Leaflet `[lat, lng]` tuple into a GeoJSON `[lng, lat]` tuple.
 */
export function leafletToGeoJson(coord: LeafletLatLng): GeoJsonLngLat {
  const [lat, lng] = coord;
  validateCoordinates(lng, lat);
  return [lng, lat];
}

/**
 * Convert a sequence of GeoJSON `[lng, lat]` coordinates to Leaflet `[lat, lng]` order.
 */
export function geoJsonPolylineToLeaflet(
  coords: ReadonlyArray<GeoJsonLngLat>
): LeafletLatLng[] {
  return coords.map((point) => geoJsonToLeaflet(point));
}

/**
 * Convert a sequence of Leaflet `[lat, lng]` coordinates to GeoJSON `[lng, lat]` order.
 */
export function leafletPolylineToGeoJson(
  coords: ReadonlyArray<LeafletLatLng>
): GeoJsonLngLat[] {
  return coords.map((point) => leafletToGeoJson(point));
}

/**
 * Compute an interior corridor point `[lat, lng]` for cascade blockage injection.
 */
export function polylineMidpoint(
  coords: ReadonlyArray<LeafletLatLng>
): LeafletLatLng | null {
  if (coords.length === 0) {
    return null;
  }
  if (coords.length === 1) {
    const [lat, lng] = coords[0];
    validateCoordinates(lng, lat);
    return [lat, lng];
  }
  if (coords.length === 2) {
    const [latA, lngA] = coords[0];
    const [latB, lngB] = coords[1];
    validateCoordinates(lngA, latA);
    validateCoordinates(lngB, latB);
    return [(latA + latB) / 2, (lngA + lngB) / 2];
  }

  const midIdx = Math.min(
    coords.length - 2,
    Math.max(1, Math.floor(coords.length / 2))
  );
  const [lat, lng] = coords[midIdx];
  validateCoordinates(lng, lat);
  return [lat, lng];
}

/**
 * Find the closest vertex index in `coords` to `target` using equirectangular scaling.
 */
export function closestPointIndexOnPolyline(
  coords: ReadonlyArray<LeafletLatLng>,
  target: LeafletLatLng
): number {
  if (coords.length === 0) {
    return -1;
  }
  const [targetLat, targetLng] = target;
  validateCoordinates(targetLng, targetLat);
  const cosLat = Math.cos((targetLat * Math.PI) / 180);

  let bestIdx = 0;
  let bestDistSq = Number.POSITIVE_INFINITY;
  for (let i = 0; i < coords.length; i += 1) {
    const [lat, lng] = coords[i];
    const dLat = lat - targetLat;
    const dLng = (lng - targetLng) * cosLat;
    const distSq = dLat * dLat + dLng * dLng;
    if (distSq < bestDistSq) {
      bestDistSq = distSq;
      bestIdx = i;
    }
  }
  return bestIdx;
}

/**
 * Compute great-circle Haversine distance in meters between two `[lat, lng]` points.
 */
export function haversineMetersLatLng(
  a: LeafletLatLng,
  b: LeafletLatLng
): number {
  const R = 6371000;
  const toRad = Math.PI / 180;
  const dLat = (b[0] - a[0]) * toRad;
  const dLng = (b[1] - a[1]) * toRad;
  const lat1 = a[0] * toRad;
  const lat2 = b[0] * toRad;
  const sinDLat = Math.sin(dLat / 2);
  const sinDLng = Math.sin(dLng / 2);
  const h =
    sinDLat * sinDLat + Math.cos(lat1) * Math.cos(lat2) * sinDLng * sinDLng;
  return 2 * R * Math.atan2(Math.sqrt(h), Math.sqrt(Math.max(0, 1 - h)));
}

/**
 * Minimum distance in meters from `target` to any segment of `polyline` (`[lat, lng][]`).
 */
export function distancePointToPolylineMeters(
  target: LeafletLatLng,
  polyline: ReadonlyArray<LeafletLatLng>
): number {
  if (polyline.length === 0) return Number.POSITIVE_INFINITY;
  if (polyline.length === 1) return haversineMetersLatLng(target, polyline[0]);

  const [tLat, tLng] = target;
  const cosLat = Math.cos((tLat * Math.PI) / 180);
  const mPerDegLat = 111320;
  const mPerDegLng = 111320 * cosLat;

  let best = Number.POSITIVE_INFINITY;
  for (let i = 0; i < polyline.length - 1; i += 1) {
    const [aLat, aLng] = polyline[i];
    const [bLat, bLng] = polyline[i + 1];
    const ax = (aLng - tLng) * mPerDegLng;
    const ay = (aLat - tLat) * mPerDegLat;
    const bx = (bLng - tLng) * mPerDegLng;
    const by = (bLat - tLat) * mPerDegLat;
    const abx = bx - ax;
    const aby = by - ay;
    const abLenSq = abx * abx + aby * aby;
    const t =
      abLenSq > 1e-9
        ? Math.max(0, Math.min(1, -(ax * abx + ay * aby) / abLenSq))
        : 0;
    const dx = ax + abx * t;
    const dy = ay + aby * t;
    const d = Math.hypot(dx, dy);
    if (d < best) {
      best = d;
    }
  }
  return best;
}

/** Return true when `point` falls within `thresholdM` of any active segment on `polyline`. */
export function isPointNearPolyline(
  point: LeafletLatLng,
  polyline: ReadonlyArray<LeafletLatLng>,
  thresholdM: number
): boolean {
  return distancePointToPolylineMeters(point, polyline) <= thresholdM;
}

/** Fast deterministic coordinate fingerprint for detecting route geometry changes cleanly. */
export function coordsSignature(
  coords: ReadonlyArray<LeafletLatLng> | null | undefined
): string {
  if (!coords || coords.length === 0) return 'none';
  let minLat = Infinity;
  let maxLat = -Infinity;
  let minLng = Infinity;
  let maxLng = -Infinity;
  let checksum = 0;
  for (let i = 0; i < coords.length; i += 1) {
    const [lat, lng] = coords[i];
    if (lat < minLat) minLat = lat;
    if (lat > maxLat) maxLat = lat;
    if (lng < minLng) minLng = lng;
    if (lng > maxLng) maxLng = lng;
    checksum += (lat * 1000 + lng * 1000) * ((i % 7) + 1);
  }
  const mid = coords[Math.floor(coords.length / 2)];
  return `${coords.length}:${coords[0][0].toFixed(5)},${coords[0][1].toFixed(5)}|${mid[0].toFixed(5)},${mid[1].toFixed(5)}|${coords[coords.length - 1][0].toFixed(5)},${coords[coords.length - 1][1].toFixed(5)}|${minLat.toFixed(4)},${minLng.toFixed(4)}-${maxLat.toFixed(4)},${maxLng.toFixed(4)}|${checksum.toFixed(1)}`;
}
