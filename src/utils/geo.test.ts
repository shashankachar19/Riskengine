import { describe, expect, it } from 'vitest';
import {
  closestPointIndexOnPolyline,
  coordsSignature,
  distancePointToPolylineMeters,
  geoJsonPolylineToLeaflet,
  geoJsonToLeaflet,
  isPointNearPolyline,
  leafletPolylineToGeoJson,
  leafletToGeoJson,
  polylineMidpoint,
  type LeafletLatLng,
} from './geo';
import type { GeoJsonLngLat } from '../types/protocol';

describe('geo coordinate utilities', () => {
  it('converts backend GeoJSON [lng, lat] to Leaflet [lat, lng]', () => {
    const sandurDepot: GeoJsonLngLat = [76.55904, 15.09923];
    expect(geoJsonToLeaflet(sandurDepot)).toEqual([15.09923, 76.55904]);

    const dubaiCreek: GeoJsonLngLat = [55.352, 25.221];
    expect(geoJsonToLeaflet(dubaiCreek)).toEqual([25.221, 55.352]);
  });

  it('converts Leaflet [lat, lng] click point to backend GeoJSON [lng, lat]', () => {
    const clicked: LeafletLatLng = [27.60638, 88.64839];
    expect(leafletToGeoJson(clicked)).toEqual([88.64839, 27.60638]);
  });

  it('converts polylines cleanly in both directions without mutating inputs', () => {
    const geoPoly: GeoJsonLngLat[] = [
      [76.55904, 15.09923],
      [76.552, 15.091],
      [76.54372, 15.0817],
    ];
    const leafletPoly = geoJsonPolylineToLeaflet(geoPoly);
    expect(leafletPoly).toEqual([
      [15.09923, 76.55904],
      [15.091, 76.552],
      [15.0817, 76.54372],
    ]);
    expect(leafletPolylineToGeoJson(leafletPoly)).toEqual(geoPoly);
    expect(geoPoly[0]).toEqual([76.55904, 15.09923]);
  });

  it('rejects non-finite and out-of-range coordinates', () => {
    expect(() => geoJsonToLeaflet([Number.NaN, 15.0])).toThrow(RangeError);
    expect(() => geoJsonToLeaflet([181.0, 15.0])).toThrow(RangeError);
    expect(() => geoJsonToLeaflet([76.5, -91.0])).toThrow(RangeError);
    expect(() => leafletToGeoJson([Number.POSITIVE_INFINITY, 55.3])).toThrow(
      RangeError
    );
    expect(() => leafletToGeoJson([95.0, 55.3])).toThrow(RangeError);
    expect(() => leafletToGeoJson([25.2, -185.0])).toThrow(RangeError);
  });

  it('computes polyline midpoint safely across empty, short, and multi-vertex paths', () => {
    expect(polylineMidpoint([])).toBeNull();
    expect(polylineMidpoint([[15.09, 76.55]])).toEqual([15.09, 76.55]);
    expect(
      polylineMidpoint([
        [15.0, 76.0],
        [16.0, 78.0],
      ])
    ).toEqual([15.5, 77.0]);

    const multi: LeafletLatLng[] = [
      [15.1, 76.56],
      [15.095, 76.555],
      [15.09, 76.55],
      [15.085, 76.545],
      [15.08, 76.54],
    ];
    expect(polylineMidpoint(multi)).toEqual([15.09, 76.55]);
  });

  it('locates the closest route vertex index for dynamic hazard braking', () => {
    const route: LeafletLatLng[] = [
      [15.1, 76.56],
      [15.095, 76.555],
      [15.09, 76.55],
      [15.085, 76.545],
      [15.08, 76.54],
    ];
    expect(closestPointIndexOnPolyline(route, [15.0898, 76.5502])).toBe(2);
    expect(closestPointIndexOnPolyline([], [15.09, 76.55])).toBe(-1);
  });

  it('detects dynamic route coordinate changes and blockage proximity accurately', () => {
    const routeA: LeafletLatLng[] = [
      [15.1, 76.56],
      [15.095, 76.555],
      [15.09, 76.55],
    ];
    const routeB: LeafletLatLng[] = [
      [15.1, 76.56],
      [15.094, 76.558],
      [15.09, 76.55],
    ];
    expect(coordsSignature(routeA)).toBe(coordsSignature([...routeA]));
    expect(coordsSignature(routeA)).not.toBe(coordsSignature(routeB));
    expect(coordsSignature(null)).toBe('none');

    const nearDist = distancePointToPolylineMeters([15.095, 76.5551], routeA);
    expect(nearDist).toBeLessThan(20);
    expect(isPointNearPolyline([15.095, 76.5551], routeA, 120)).toBe(true);
    expect(isPointNearPolyline([15.2, 76.8], routeA, 120)).toBe(false);
  });
});
