import React, { useEffect, useMemo, useRef, useState } from 'react';
import L from 'leaflet';
import {
  Camera,
  Image as ImageIcon,
  X,
  Search,
  Crosshair,
  Minus,
  Plus,
  MapPin,
  Loader2,
  Trash2,
} from 'lucide-react';
import { Language, LeftItem, MapStyle, PlaceSuggestion } from '../types';
import { Translations } from '../i18n';
import { compressImageWithThumb, formatCoords, safeRandomId } from '../imageUtils';
import { reverseGeocode, searchPlaces } from '../geocoding';

interface ItemFormModalProps {
  isOpen: boolean;
  editingItem: LeftItem | null;
  prefillLocation: { lat: number; lng: number; placeName: string } | null;
  existingItems: LeftItem[];
  lang: Language;
  mapStyle: MapStyle;
  t: Translations;
  onClose: () => void;
  onSave: (item: LeftItem) => Promise<void>;
}

const DEFAULT_CENTER: [number, number] = [51.9385, 8.8732]; // Detmold / Central Europe

function createPickerIcon(): L.DivIcon {
  return L.divIcon({
    className: 'lh-pin-wrapper',
    html: `
      <div class="lh-pin lh-pin--selected">
        <div class="lh-pin__box"><span class="lh-pin__count">●</span></div>
        <div class="lh-pin__tail"></div>
      </div>
    `,
    iconSize: [32, 40],
    iconAnchor: [16, 38],
  });
}

export const ItemFormModal: React.FC<ItemFormModalProps> = ({
  isOpen,
  editingItem,
  prefillLocation,
  existingItems,
  lang,
  mapStyle,
  t,
  onClose,
  onSave,
}) => {
  const [name, setName] = useState('');
  const [quantity, setQuantity] = useState(1);
  const [dateLeft, setDateLeft] = useState(() => new Date().toISOString().slice(0, 10));
  const [note, setNote] = useState('');
  const [photoDataUrl, setPhotoDataUrl] = useState<string | undefined>(undefined);
  const [thumbDataUrl, setThumbDataUrl] = useState<string | undefined>(undefined);
  const [compressing, setCompressing] = useState(false);

  const [lat, setLat] = useState<number | null>(null);
  const [lng, setLng] = useState<number | null>(null);
  const [placeName, setPlaceName] = useState('');
  const [address, setAddress] = useState<string | undefined>(undefined);

  const [searchQuery, setSearchQuery] = useState('');
  const [suggestions, setSuggestions] = useState<PlaceSuggestion[]>([]);
  const [activeSuggestionIdx, setActiveSuggestionIdx] = useState(-1);
  const [searching, setSearching] = useState(false);
  const [searchAttempted, setSearchAttempted] = useState(false);
  const [usedFullOsm, setUsedFullOsm] = useState(false);
  const [locatingGps, setLocatingGps] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const cameraInputRef = useRef<HTMLInputElement | null>(null);
  const galleryInputRef = useRef<HTMLInputElement | null>(null);
  const mapContainerRef = useRef<HTMLDivElement | null>(null);
  const mapInstanceRef = useRef<L.Map | null>(null);
  const markerRef = useRef<L.Marker | null>(null);
  const reverseAbortRef = useRef<AbortController | null>(null);

  // Deduplicated recent places for 1-tap reuse
  const recentPlaces = useMemo(() => {
    const seen = new Map<string, { placeName: string; address?: string; lat: number; lng: number }>();
    for (const item of existingItems) {
      const key = `${item.placeName.trim().toLowerCase()}_${item.lat.toFixed(2)}_${item.lng.toFixed(2)}`;
      if (item.placeName.trim() && !seen.has(key)) {
        seen.set(key, {
          placeName: item.placeName,
          address: item.address,
          lat: item.lat,
          lng: item.lng,
        });
      }
      if (seen.size >= 6) break;
    }
    return Array.from(seen.values());
  }, [existingItems]);

  // Reset form state when modal opens
  useEffect(() => {
    if (!isOpen) return;
    setErrorMsg(null);
    setSuggestions([]);
    setActiveSuggestionIdx(-1);
    setSearchQuery('');
    setSearchAttempted(false);
    setUsedFullOsm(false);

    if (editingItem) {
      setName(editingItem.name);
      setQuantity(editingItem.quantity);
      setDateLeft(editingItem.dateLeft);
      setNote(editingItem.note);
      setPhotoDataUrl(editingItem.photoDataUrl);
      setThumbDataUrl(editingItem.thumbDataUrl);
      setLat(editingItem.lat);
      setLng(editingItem.lng);
      setPlaceName(editingItem.placeName);
      setAddress(editingItem.address);
    } else {
      setName('');
      setQuantity(1);
      setDateLeft(new Date().toISOString().slice(0, 10));
      setNote('');
      setPhotoDataUrl(undefined);
      setThumbDataUrl(undefined);
      if (prefillLocation) {
        setLat(prefillLocation.lat);
        setLng(prefillLocation.lng);
        setPlaceName(prefillLocation.placeName);
        setAddress(undefined);
      } else {
        setLat(null);
        setLng(null);
        setPlaceName('');
        setAddress(undefined);
      }
    }
  }, [isOpen, editingItem, prefillLocation]);

  const placePinOnMap = (newLat: number, newLng: number, shouldZoom = false) => {
    const map = mapInstanceRef.current;
    if (!map) return;

    if (!markerRef.current) {
      const m = L.marker([newLat, newLng], {
        draggable: true,
        icon: createPickerIcon(),
      }).addTo(map);

      m.on('dragend', () => {
        const pos = m.getLatLng();
        handleMapPick(pos.lat, pos.lng);
      });
      markerRef.current = m;
    } else {
      markerRef.current.setLatLng([newLat, newLng]);
    }

    if (shouldZoom) {
      map.flyTo([newLat, newLng], Math.max(map.getZoom(), 13), { duration: 0.4 });
    }
  };

  const handleMapPick = async (pickedLat: number, pickedLng: number) => {
    setLat(pickedLat);
    setLng(pickedLng);
    setErrorMsg(null);
    placePinOnMap(pickedLat, pickedLng, false);

    reverseAbortRef.current?.abort();
    const controller = new AbortController();
    reverseAbortRef.current = controller;

    const info = await reverseGeocode(pickedLat, pickedLng, lang, controller.signal);
    if (info && !controller.signal.aborted) {
      setPlaceName(info.placeName);
      setAddress(info.address);
    }
  };

  // Initialize interactive mini OpenStreetMap when modal opens
  useEffect(() => {
    if (!isOpen || !mapContainerRef.current) return;

    const initialCenter: [number, number] =
      editingItem
        ? [editingItem.lat, editingItem.lng]
        : prefillLocation
          ? [prefillLocation.lat, prefillLocation.lng]
          : DEFAULT_CENTER;
    const initialZoom = editingItem || prefillLocation ? 13 : 5;

    const map = L.map(mapContainerRef.current, {
      center: initialCenter,
      zoom: initialZoom,
      zoomControl: true,
    });

    L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
      maxZoom: 19,
      updateWhenIdle: true,
      updateWhenZooming: false,
      keepBuffer: 2,
      attribution: '&copy; OSM',
    }).addTo(map);

    map.on('click', (e: L.LeafletMouseEvent) => {
      handleMapPick(e.latlng.lat, e.latlng.lng);
    });

    mapInstanceRef.current = map;
    markerRef.current = null;

    if (editingItem) {
      placePinOnMap(editingItem.lat, editingItem.lng, false);
    } else if (prefillLocation) {
      placePinOnMap(prefillLocation.lat, prefillLocation.lng, false);
    }

    const timer = window.setTimeout(() => map.invalidateSize(), 120);

    return () => {
      window.clearTimeout(timer);
      reverseAbortRef.current?.abort();
      map.remove();
      mapInstanceRef.current = null;
      markerRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen]);

  // Fast type-ahead hybrid autocomplete (Open-Meteo + OpenStreetMap Nominatim)
  useEffect(() => {
    if (!isOpen) return;
    const trimmed = searchQuery.trim();
    const hasCjk = /[\u3400-\u9fff\uf900-\ufaff]/.test(trimmed);
    if (!trimmed || (!hasCjk && trimmed.length < 2)) {
      setSuggestions([]);
      setActiveSuggestionIdx(-1);
      setSearchAttempted(false);
      setUsedFullOsm(false);
      return;
    }

    const controller = new AbortController();
    setUsedFullOsm(false);
    const timer = window.setTimeout(async () => {
      setSearching(true);
      try {
        const results = await searchPlaces(trimmed, lang, controller.signal, false);
        if (!controller.signal.aborted) {
          setSuggestions(results);
          setActiveSuggestionIdx(results.length > 0 ? 0 : -1);
          setSearchAttempted(true);
        }
      } catch {
        if (!controller.signal.aborted) {
          setSuggestions([]);
          setActiveSuggestionIdx(-1);
          setSearchAttempted(true);
        }
      } finally {
        if (!controller.signal.aborted) {
          setSearching(false);
        }
      }
    }, 220);

    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [searchQuery, lang, isOpen]);

  const handleSelectSuggestion = (s: PlaceSuggestion) => {
    setLat(s.lat);
    setLng(s.lng);
    setPlaceName(s.shortName);
    setAddress(s.subtitle);
    setSearchQuery('');
    setSuggestions([]);
    setActiveSuggestionIdx(-1);
    setSearchAttempted(false);
    setUsedFullOsm(false);
    setErrorMsg(null);
    placePinOnMap(s.lat, s.lng, true);
  };

  const handleSearchMoreOsm = async () => {
    const trimmed = searchQuery.trim();
    if (!trimmed) return;
    setSearching(true);
    setUsedFullOsm(true);
    try {
      const results = await searchPlaces(trimmed, lang, undefined, true);
      setSuggestions(results);
      setActiveSuggestionIdx(results.length > 0 ? 0 : -1);
      setSearchAttempted(true);
    } catch {
      setSuggestions([]);
    } finally {
      setSearching(false);
    }
  };

  const handleSearchKeyDown = async (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'ArrowDown') {
      if (suggestions.length > 0) {
        e.preventDefault();
        setActiveSuggestionIdx((prev) => (prev + 1) % suggestions.length);
      }
      return;
    }
    if (e.key === 'ArrowUp') {
      if (suggestions.length > 0) {
        e.preventDefault();
        setActiveSuggestionIdx((prev) => (prev <= 0 ? suggestions.length - 1 : prev - 1));
      }
      return;
    }
    if (e.key === 'Escape') {
      setSuggestions([]);
      setActiveSuggestionIdx(-1);
      return;
    }
    if (e.key === 'Enter') {
      e.preventDefault();
      if (suggestions.length > 0 && activeSuggestionIdx >= 0 && suggestions[activeSuggestionIdx]) {
        handleSelectSuggestion(suggestions[activeSuggestionIdx]);
        return;
      }
      await handleSearchMoreOsm();
    }
  };

  const renderHighlightedName = (text: string) => {
    const q = searchQuery.trim();
    if (!q) return text;
    const idx = text.toLowerCase().indexOf(q.toLowerCase());
    if (idx === -1) return text;
    return (
      <>
        {text.slice(0, idx)}
        <mark className="suggestion-mark">{text.slice(idx, idx + q.length)}</mark>
        {text.slice(idx + q.length)}
      </>
    );
  };

  const handleUseGps = () => {
    if (!navigator.geolocation) {
      setErrorMsg(t.gpsError);
      return;
    }
    setLocatingGps(true);
    setErrorMsg(null);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setLocatingGps(false);
        const { latitude, longitude } = pos.coords;
        handleMapPick(latitude, longitude);
        mapInstanceRef.current?.flyTo([latitude, longitude], 15, { duration: 0.45 });
      },
      () => {
        setLocatingGps(false);
        setErrorMsg(t.gpsError);
      },
      { enableHighAccuracy: true, timeout: 10000 }
    );
  };

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setCompressing(true);
    try {
      const { photoDataUrl: compressed, thumbDataUrl: thumb } = await compressImageWithThumb(file);
      setPhotoDataUrl(compressed);
      setThumbDataUrl(thumb);
    } catch {
      // Keep previous photo on failure
    } finally {
      setCompressing(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) {
      setErrorMsg(t.validationName);
      return;
    }
    if (lat === null || lng === null) {
      setErrorMsg(t.validationLocation);
      return;
    }

    setSaving(true);
    const now = new Date().toISOString();
    const item: LeftItem = {
      id: editingItem?.id ?? safeRandomId(),
      name: name.trim(),
      quantity: Math.max(1, Number(quantity) || 1),
      note: note.trim(),
      dateLeft: dateLeft || now.slice(0, 10),
      status: editingItem?.status ?? 'active',
      takenAt: editingItem?.takenAt,
      placeName: placeName.trim() || formatCoords(lat, lng),
      address,
      lat,
      lng,
      photoDataUrl,
      thumbDataUrl,
      createdAt: editingItem?.createdAt ?? now,
      updatedAt: now,
    };

    try {
      await onSave(item);
      onClose();
    } finally {
      setSaving(false);
    }
  };

  if (!isOpen) return null;

  return (
    <div className="modal-backdrop" role="dialog" aria-modal="true" aria-label={editingItem ? t.editItem : t.addItem}>
      <div className="modal-panel modal-panel--form">
        <div className="modal-header">
          <div>
            <span className="eyebrow">NT-08 · ENTRY</span>
            <h2 className="modal-title">{editingItem ? t.editItem : t.addItem}</h2>
          </div>
          <button type="button" className="icon-close" onClick={onClose} aria-label={t.close}>
            <X size={20} />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="form-body">
          {/* Hidden camera & gallery file inputs */}
          <input
            ref={cameraInputRef}
            type="file"
            accept="image/*"
            capture="environment"
            className="sr-only"
            onChange={handleFileChange}
          />
          <input
            ref={galleryInputRef}
            type="file"
            accept="image/*"
            className="sr-only"
            onChange={handleFileChange}
          />

          {/* 1. PHOTO */}
          <section className="form-section">
            <label className="field-label">{t.photoLabel}</label>
            {photoDataUrl ? (
              <div className="photo-preview">
                <img src={photoDataUrl} alt={name || 'Preview'} />
                <div className="photo-preview__bar">
                  <button
                    type="button"
                    className="btn-outline-sm"
                    onClick={() => cameraInputRef.current?.click()}
                  >
                    <Camera size={14} />
                    <span>{t.takePhoto}</span>
                  </button>
                  <button
                    type="button"
                    className="btn-outline-sm"
                    onClick={() => galleryInputRef.current?.click()}
                  >
                    <ImageIcon size={14} />
                    <span>{t.fromGallery}</span>
                  </button>
                  <button
                    type="button"
                    className="btn-outline-sm btn-outline-sm--danger"
                    onClick={() => {
                      setPhotoDataUrl(undefined);
                      setThumbDataUrl(undefined);
                    }}
                    aria-label={t.removePhoto}
                  >
                    <Trash2 size={14} />
                  </button>
                </div>
              </div>
            ) : (
              <div className="photo-drop">
                {compressing ? (
                  <div className="photo-drop__loading">
                    <Loader2 size={20} className="spin" />
                    <span>{t.compressingPhoto}</span>
                  </div>
                ) : (
                  <>
                    <p className="photo-drop__hint">{t.photoOptional}</p>
                    <div className="photo-drop__actions">
                      <button
                        type="button"
                        className="btn-ink"
                        onClick={() => cameraInputRef.current?.click()}
                      >
                        <Camera size={16} />
                        <span>{t.takePhoto}</span>
                      </button>
                      <button
                        type="button"
                        className="btn-outline"
                        onClick={() => galleryInputRef.current?.click()}
                      >
                        <ImageIcon size={16} />
                        <span>{t.fromGallery}</span>
                      </button>
                    </div>
                  </>
                )}
              </div>
            )}
          </section>

          {/* 2. DETAILS */}
          <section className="form-section">
            <div className="field">
              <label className="field-label" htmlFor="lh-item-name">
                {t.nameLabel} *
              </label>
              <input
                id="lh-item-name"
                type="text"
                className="text-input"
                value={name}
                onChange={(e) => {
                  setName(e.target.value);
                  setErrorMsg(null);
                }}
                placeholder={t.namePlaceholder}
                autoComplete="off"
              />
            </div>

            <div className="form-grid-2">
              <div className="field">
                <label className="field-label" htmlFor="lh-item-qty">
                  {t.quantityLabel}
                </label>
                <div className="qty-input-group">
                  <button
                    type="button"
                    className="qty-input-btn"
                    onClick={() => setQuantity((q) => Math.max(1, q - 1))}
                    aria-label="-1"
                  >
                    <Minus size={15} />
                  </button>
                  <input
                    id="lh-item-qty"
                    type="number"
                    min={1}
                    max={9999}
                    className="qty-number-input"
                    value={quantity}
                    onChange={(e) => setQuantity(Math.max(1, parseInt(e.target.value, 10) || 1))}
                  />
                  <button
                    type="button"
                    className="qty-input-btn"
                    onClick={() => setQuantity((q) => q + 1)}
                    aria-label="+1"
                  >
                    <Plus size={15} />
                  </button>
                </div>
              </div>

              <div className="field">
                <label className="field-label" htmlFor="lh-item-date">
                  {t.dateLabel}
                </label>
                <input
                  id="lh-item-date"
                  type="date"
                  className="text-input text-input--mono"
                  value={dateLeft}
                  onChange={(e) => setDateLeft(e.target.value)}
                />
              </div>
            </div>

            <div className="field">
              <label className="field-label" htmlFor="lh-item-note">
                {t.noteLabel}
              </label>
              <textarea
                id="lh-item-note"
                rows={2}
                className="text-input textarea-input"
                value={note}
                onChange={(e) => setNote(e.target.value)}
                placeholder={t.notePlaceholder}
              />
            </div>
          </section>

          {/* 3. OPENSTREETMAP LOCATION PICKER */}
          <section className="form-section">
            <label className="field-label">{t.locationLabel} *</label>

            <div className="place-search-row">
              <div className="place-search-box">
                <Search size={15} className="place-search-box__icon" />
                <input
                  type="text"
                  className="text-input text-input--with-icon"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  onKeyDown={handleSearchKeyDown}
                  placeholder={t.searchPlacePlaceholder}
                  autoComplete="off"
                  role="combobox"
                  aria-expanded={suggestions.length > 0}
                  aria-autocomplete="list"
                />
                {searching ? (
                  <Loader2 size={15} className="place-search-box__spin spin" />
                ) : searchQuery ? (
                  <button
                    type="button"
                    className="place-search-box__clear"
                    onClick={() => {
                      setSearchQuery('');
                      setSuggestions([]);
                      setSearchAttempted(false);
                    }}
                    aria-label={t.close}
                  >
                    <X size={14} />
                  </button>
                ) : null}
              </div>

              <button
                type="button"
                className="btn-outline gps-btn"
                onClick={handleUseGps}
                disabled={locatingGps}
                title={t.useGps}
              >
                {locatingGps ? <Loader2 size={15} className="spin" /> : <Crosshair size={15} />}
                <span>{t.useGps}</span>
              </button>
            </div>

            {/* Structured autocomplete suggestions (powiat, gmina, voivodeship, China, worldwide) */}
            {(suggestions.length > 0 || (searchAttempted && !searching && searchQuery.trim().length > 0)) && (
              <div className="suggestions-list" role="listbox">
                {suggestions.length === 0 ? (
                  <div className="suggestions-empty">{t.noPlaceResults}</div>
                ) : (
                  suggestions.map((s, idx) => (
                    <button
                      key={s.id}
                      type="button"
                      role="option"
                      aria-selected={idx === activeSuggestionIdx}
                      className={`suggestion-item ${
                        idx === activeSuggestionIdx ? 'suggestion-item--active' : ''
                      }`}
                      onMouseEnter={() => setActiveSuggestionIdx(idx)}
                      onClick={() => handleSelectSuggestion(s)}
                    >
                      <MapPin size={14} className="suggestion-item__pin" />
                      <div className="suggestion-item__content">
                        <div className="suggestion-item__head">
                          <strong>{renderHighlightedName(s.shortName)}</strong>
                          <div className="suggestion-item__badges">
                            {s.regionBadge && (
                              <span className="suggestion-badge">{s.regionBadge}</span>
                            )}
                            {s.countryCode && (
                              <span className="suggestion-cc">{s.countryCode}</span>
                            )}
                          </div>
                        </div>
                        <span className="suggestion-item__sub">{s.subtitle}</span>
                      </div>
                    </button>
                  ))
                )}

                {!usedFullOsm && searchQuery.trim().length >= 2 && (
                  <button
                    type="button"
                    className="suggestions-more-btn"
                    onClick={handleSearchMoreOsm}
                    disabled={searching}
                  >
                    <Search size={12} />
                    <span>{t.searchMoreOsm}</span>
                  </button>
                )}
              </div>
            )}

            {/* Quick recent places */}
            {recentPlaces.length > 0 && (
              <div className="recent-places">
                <span className="recent-places__label">{t.recentPlaces}:</span>
                <div className="recent-places__chips">
                  {recentPlaces.map((rp) => (
                    <button
                      key={`${rp.placeName}_${rp.lat}`}
                      type="button"
                      className={`chip-sm ${
                        placeName.toLowerCase() === rp.placeName.toLowerCase() ? 'chip-sm--active' : ''
                      }`}
                      onClick={() => {
                        setLat(rp.lat);
                        setLng(rp.lng);
                        setPlaceName(rp.placeName);
                        setAddress(rp.address);
                        setErrorMsg(null);
                        placePinOnMap(rp.lat, rp.lng, true);
                      }}
                    >
                      {rp.placeName}
                    </button>
                  ))}
                </div>
              </div>
            )}

            {/* Interactive mini OSM map */}
            <div className={`picker-map-wrap ${mapStyle === 'mono' ? 'osm-mono' : 'osm-color'}`}>
              <div ref={mapContainerRef} className="picker-map" />
              <div className="picker-map-hint">{t.tapMapHint}</div>
            </div>

            {/* Editable place name + live coordinates */}
            <div className="form-grid-2">
              <div className="field">
                <label className="field-label" htmlFor="lh-place-name">
                  {t.placeNameLabel}
                </label>
                <input
                  id="lh-place-name"
                  type="text"
                  className="text-input"
                  value={placeName}
                  onChange={(e) => setPlaceName(e.target.value)}
                  placeholder={t.placeNamePlaceholder}
                />
                {address && <span className="selected-region-hint">{address}</span>}
              </div>

              <div className="field">
                <label className="field-label">{t.coordinatesLabel}</label>
                <div className="coords-readout">
                  {lat !== null && lng !== null ? formatCoords(lat, lng) : '—'}
                </div>
              </div>
            </div>
          </section>

          {errorMsg && <div className="form-error">{errorMsg}</div>}

          <div className="modal-footer">
            <button type="button" className="btn-outline" onClick={onClose}>
              {t.cancel}
            </button>
            <button type="submit" className="btn-ink" disabled={saving || compressing}>
              {saving ? <Loader2 size={16} className="spin" /> : null}
              <span>{editingItem ? t.saveChanges : t.save}</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
