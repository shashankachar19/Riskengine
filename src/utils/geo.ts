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
