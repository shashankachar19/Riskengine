import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { Layers } from 'lucide-react';

export type BasemapMode = 'satellite' | 'dark';

export function installTiles(basemapGroup: L.LayerGroup, basemapMode: BasemapMode) {
  if (basemapMode === 'satellite') {
    L.tileLayer(
      'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}',
      { maxZoom: 19 }
    ).addTo(basemapGroup);
    L.tileLayer(
      'https://server.arcgisonline.com/ArcGIS/rest/services/Reference/World_Boundaries_and_Places/MapServer/tile/{z}/{y}/{x}',
      { maxZoom: 19 }
    ).addTo(basemapGroup);
  } else {
    L.tileLayer(
      'https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Dark_Gray_Base/MapServer/tile/{z}/{y}/{x}',
      { maxNativeZoom: 16, maxZoom: 19 }
    ).addTo(basemapGroup);
    L.tileLayer(
      'https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Dark_Gray_Reference/MapServer/tile/{z}/{y}/{x}',
      { maxNativeZoom: 16, maxZoom: 19 }
    ).addTo(basemapGroup);
  }
  return basemapGroup.getLayers()[0] as L.TileLayer;
}

export function BasemapToggle({ basemapMode, setBasemapMode, compact = false }: {
  compact?: boolean
  basemapMode: BasemapMode;
  setBasemapMode: (next: BasemapMode) => void;
}) {
  return (
    <div
      data-testid="map-layer-toggle"
      className="inline-flex items-center gap-0.5 pointer-events-auto select-none"
      onClick={(e) => e.stopPropagation()}
      onMouseDown={(e) => e.stopPropagation()}
    >
      {!compact && <Layers className="w-3 h-3 text-[var(--re-dark-accent)] ml-1.5 mr-0.5 shrink-0" />}
      <button
        type="button"
        data-testid="basemap-satellite-btn"
        aria-pressed={basemapMode === 'satellite'}
        onClick={() => setBasemapMode('satellite')}
        className={`px-2 py-1 rounded-lg text-[10px] font-mono font-black tracking-wider uppercase transition-all cursor-pointer ${
          basemapMode === 'satellite'
            ? 're-btn-accent shadow-sm'
            : 'text-[var(--re-map-hud-fg)]/80 hover:text-[var(--re-map-hud-fg)] hover:bg-white/10'
        }`}
      >
        Satellite
      </button>
      <button
        type="button"
        data-testid="basemap-dark-btn"
        aria-pressed={basemapMode === 'dark'}
        onClick={() => setBasemapMode('dark')}
        className={`px-2 py-1 rounded-lg text-[10px] font-mono font-black tracking-wider uppercase transition-all cursor-pointer ${
          basemapMode === 'dark'
            ? 're-btn-accent shadow-sm'
            : 'text-[var(--re-map-hud-fg)]/80 hover:text-[var(--re-map-hud-fg)] hover:bg-white/10'
        }`}
      >
        {compact ? 'Dark' : 'Dark Tactical'}
      </button>
    </div>
  );
}
