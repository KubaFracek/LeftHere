import React, { useEffect, useMemo, useRef } from 'react';
import L from 'leaflet';
import { Plus, Minus, Maximize2, Layers, X, MapPin } from 'lucide-react';
import { LeftItem, LocationCluster, MapStyle } from '../types';
import { Translations } from '../i18n';
import { ItemCard } from './ItemCard';
import { formatCoords } from '../imageUtils';

interface MapViewProps {
  items: LeftItem[];
  mapStyle: MapStyle;
  onToggleMapStyle: () => void;
  selectedClusterKey: string | null;
  onSelectClusterKey: (key: string | null) => void;
  focusTarget: { lat: number; lng: number; seq: number } | null;
  t: Translations;
  onQuantityDelta: (item: LeftItem, delta: number) => void;
  onToggleStatus: (item: LeftItem) => void;
  onEdit: (item: LeftItem) => void;
  onDelete: (item: LeftItem) => void;
  onOpenPhoto: (item: LeftItem) => void;
  onAddAtLocation: (loc: { lat: number; lng: number; placeName: string }) => void;
}

/**
 * Groups items that are within ~150m of each other so multiple items in the same spot
 * (e.g., Detmold house) appear cleanly under one numbered marker.
 */
export function buildClusters(items: LeftItem[]): LocationCluster[] {
  const clusters: LocationCluster[] = [];
  const thresholdDeg = 0.0018;

  for (const item of items) {
    let matched: LocationCluster | undefined;
    for (const c of clusters) {
      if (Math.abs(c.lat - item.lat) <= thresholdDeg && Math.abs(c.lng - item.lng) <= thresholdDeg) {
        matched = c;
        break;
      }
    }
    if (matched) {
      matched.items.push(item);
    } else {
      clusters.push({
        key: `${item.lat.toFixed(4)}_${item.lng.toFixed(4)}`,
        lat: item.lat,
        lng: item.lng,
        placeName: item.placeName,
        items: [item],
      });
    }
  }
  return clusters;
}

function createPinIcon(cluster: LocationCluster, isSelected: boolean): L.DivIcon {
  const activeCount = cluster.items.filter((i) => i.status === 'active').length;
  const totalCount = cluster.items.length;
  const allTaken = activeCount === 0;
  const badgeText = totalCount > 1 ? String(totalCount).padStart(2, '0') : '●';
  const safeLabel = cluster.placeName
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');

  return L.divIcon({
    className: 'lh-pin-wrapper',
    html: `
      <div class="lh-pin ${allTaken ? 'lh-pin--taken' : ''} ${isSelected ? 'lh-pin--selected' : ''}">
        <div class="lh-pin__box">
          <span class="lh-pin__count">${badgeText}</span>
        </div>
        <div class="lh-pin__tag">${safeLabel}</div>
        <div class="lh-pin__tail"></div>
      </div>
    `,
    iconSize: [36, 44],
    iconAnchor: [18, 42],
  });
}

const TILE_MONO_URL = 'https://{s}.basemaps.cartocdn.com/light_all/{z}/{x}/{y}{r}.png';
const TILE_COLOR_URL = 'https://{s}.basemaps.cartocdn.com/rastertiles/voyager/{z}/{x}/{y}{r}.png';
const TILE_ATTRIBUTION =
  '&copy; <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">OpenStreetMap</a> &copy; <a href="https://carto.com/attributions" target="_blank" rel="noreferrer">CARTO</a>';

export const MapView: React.FC<MapViewProps> = ({
  items,
  mapStyle,
  onToggleMapStyle,
  selectedClusterKey,
  onSelectClusterKey,
  focusTarget,
  t,
  onQuantityDelta,
  onToggleStatus,
  onEdit,
  onDelete,
  onOpenPhoto,
  onAddAtLocation,
}) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<L.Map | null>(null);
  const tileLayerRef = useRef<L.TileLayer | null>(null);
  const markersLayerRef = useRef<L.LayerGroup | null>(null);
  const hasFittedInitial = useRef(false);

  const clusters = useMemo(() => buildClusters(items), [items]);
  const selectedCluster = useMemo(
    () => clusters.find((c) => c.key === selectedClusterKey) ?? null,
    [clusters, selectedClusterKey]
  );

  // Initialize Leaflet OpenStreetMap once with fast CDN tiles
  useEffect(() => {
    if (!containerRef.current || mapRef.current) return;

    const map = L.map(containerRef.current, {
      center: [51.5, 11.5], // Central Europe default (PL / DE)
      zoom: 6,
      zoomControl: false,
      attributionControl: true,
    });

    const tiles = L.tileLayer(mapStyle === 'mono' ? TILE_MONO_URL : TILE_COLOR_URL, {
      subdomains: 'abcd',
      maxZoom: 20,
      updateWhenIdle: true,
      updateWhenZooming: false,
      keepBuffer: 2,
      crossOrigin: true,
      attribution: TILE_ATTRIBUTION,
    }).addTo(map);

    const layer = L.layerGroup().addTo(map);

    map.on('click', () => {
      onSelectClusterKey(null);
    });

    mapRef.current = map;
    tileLayerRef.current = tiles;
    markersLayerRef.current = layer;

    const resizeObs = new ResizeObserver(() => {
      map.invalidateSize();
    });
    resizeObs.observe(containerRef.current);

    return () => {
      resizeObs.disconnect();
      map.remove();
      mapRef.current = null;
      tileLayerRef.current = null;
      markersLayerRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [onSelectClusterKey]);

  // Swap tile URL cleanly when toggling Mono / Color
  useEffect(() => {
    if (!tileLayerRef.current) return;
    tileLayerRef.current.setUrl(mapStyle === 'mono' ? TILE_MONO_URL : TILE_COLOR_URL);
  }, [mapStyle]);

  // Sync markers whenever clusters or selection changes
  useEffect(() => {
    const map = mapRef.current;
    const layer = markersLayerRef.current;
    if (!map || !layer) return;

    layer.clearLayers();

    clusters.forEach((cluster) => {
      const marker = L.marker([cluster.lat, cluster.lng], {
        icon: createPinIcon(cluster, cluster.key === selectedClusterKey),
      });
      marker.on('click', (ev) => {
        L.DomEvent.stopPropagation(ev);
        onSelectClusterKey(cluster.key);
        map.flyTo([cluster.lat, cluster.lng], Math.max(map.getZoom(), 11), {
          duration: 0.45,
        });
      });
      marker.addTo(layer);
    });

    if (!hasFittedInitial.current && clusters.length > 0) {
      hasFittedInitial.current = true;
      if (clusters.length === 1) {
        map.setView([clusters[0].lat, clusters[0].lng], 12);
      } else {
        const bounds = L.latLngBounds(clusters.map((c) => [c.lat, c.lng] as [number, number]));
        map.fitBounds(bounds, { padding: [56, 56], maxZoom: 13 });
      }
    }
  }, [clusters, selectedClusterKey, onSelectClusterKey]);

  // Respond to explicit focus requests ("Show on map")
  useEffect(() => {
    if (!focusTarget || !mapRef.current) return;
    mapRef.current.flyTo([focusTarget.lat, focusTarget.lng], 13, { duration: 0.5 });
  }, [focusTarget]);

  const handleFitAll = () => {
    const map = mapRef.current;
    if (!map || clusters.length === 0) return;
    if (clusters.length === 1) {
      map.flyTo([clusters[0].lat, clusters[0].lng], 12, { duration: 0.45 });
    } else {
      const bounds = L.latLngBounds(clusters.map((c) => [c.lat, c.lng] as [number, number]));
      map.fitBounds(bounds, { padding: [56, 56], maxZoom: 14 });
    }
  };

  return (
    <div className={`map-stage ${mapStyle === 'mono' ? 'osm-mono' : 'osm-color'}`}>
      <div ref={containerRef} className="map-stage__canvas" />

      {/* Architectural floating map controls */}
      <div className="map-controls">
        <button
          type="button"
          className="map-ctrl-btn map-ctrl-btn--text"
          onClick={onToggleMapStyle}
          title={mapStyle === 'mono' ? t.mapColor : t.mapMono}
        >
          <Layers size={14} />
          <span>{mapStyle === 'mono' ? t.mapMonoShort : t.mapColorShort}</span>
        </button>

        {clusters.length > 0 && (
          <button
            type="button"
            className="map-ctrl-btn"
            onClick={handleFitAll}
            title={t.fitAll}
            aria-label={t.fitAll}
          >
            <Maximize2 size={15} />
          </button>
        )}

        <div className="map-ctrl-group">
          <button
            type="button"
            className="map-ctrl-btn"
            onClick={() => mapRef.current?.zoomIn()}
            aria-label="Zoom in"
          >
            <Plus size={16} />
          </button>
          <button
            type="button"
            className="map-ctrl-btn"
            onClick={() => mapRef.current?.zoomOut()}
            aria-label="Zoom out"
          >
            <Minus size={16} />
          </button>
        </div>
      </div>

      {/* Selected pin sheet */}
      {selectedCluster && (
        <div className="cluster-sheet" role="dialog" aria-label={selectedCluster.placeName}>
          <div className="cluster-sheet__header">
            <div className="cluster-sheet__title-group">
              <div className="cluster-sheet__place">
                <MapPin size={15} strokeWidth={2.2} />
                <span>{selectedCluster.placeName}</span>
              </div>
              <div className="cluster-sheet__sub">
                {t.itemsAtLocation(selectedCluster.items.length)} ·{' '}
                {formatCoords(selectedCluster.lat, selectedCluster.lng)}
              </div>
            </div>

            <div className="cluster-sheet__header-actions">
              <button
                type="button"
                className="btn-outline-sm"
                onClick={() =>
                  onAddAtLocation({
                    lat: selectedCluster.lat,
                    lng: selectedCluster.lng,
                    placeName: selectedCluster.placeName,
                  })
                }
              >
                <Plus size={13} />
                <span>{t.addHere}</span>
              </button>
              <button
                type="button"
                className="icon-close"
                onClick={() => onSelectClusterKey(null)}
                aria-label={t.close}
              >
                <X size={17} />
              </button>
            </div>
          </div>

          <div className="cluster-sheet__list">
            {selectedCluster.items.map((item) => (
              <ItemCard
                key={item.id}
                item={item}
                t={t}
                compact
                onQuantityDelta={onQuantityDelta}
                onToggleStatus={onToggleStatus}
                onEdit={onEdit}
                onDelete={onDelete}
                onOpenPhoto={onOpenPhoto}
              />
            ))}
          </div>
        </div>
      )}
    </div>
  );
};
