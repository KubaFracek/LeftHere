import React, { Suspense, lazy, useCallback, useEffect, useMemo, useState } from 'react';
import {
  Map as MapIcon,
  List as ListIcon,
  Plus,
  Search,
  Settings,
  X,
  Smartphone,
} from 'lucide-react';

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}
import {
  ActiveTab,
  Language,
  LeftItem,
  MapStyle,
  StatusFilter,
} from './types';
import { tFor } from './i18n';
import {
  clearTakenItems,
  deleteItem,
  getAllItems,
  importItemsMerge,
  loadLanguage,
  loadMapStyle,
  saveItem,
  saveLanguage,
  saveMapStyle,
} from './db';
import { HalftoneEmptyIllustration, HalftoneOrb } from './components/HalftoneArtwork';
import { MapView, buildClusters } from './components/MapView';
import { ItemCard } from './components/ItemCard';

const ItemFormModal = lazy(() =>
  import('./components/ItemFormModal').then((m) => ({ default: m.ItemFormModal }))
);
const SettingsModal = lazy(() =>
  import('./components/SettingsModal').then((m) => ({ default: m.SettingsModal }))
);
const Lightbox = lazy(() =>
  import('./components/Lightbox').then((m) => ({ default: m.Lightbox }))
);

export const App: React.FC = () => {
  const [items, setItems] = useState<LeftItem[]>([]);
  const [loaded, setLoaded] = useState(false);

  const [lang, setLang] = useState<Language>(() => loadLanguage());
  const [mapStyle, setMapStyle] = useState<MapStyle>(() => loadMapStyle());
  const [activeTab, setActiveTab] = useState<ActiveTab>('map');

  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('active');
  const [placeFilter, setPlaceFilter] = useState<string>('ALL');

  const [selectedClusterKey, setSelectedClusterKey] = useState<string | null>(null);
  const [highlightedItemId, setHighlightedItemId] = useState<string | null>(null);
  const [focusTarget, setFocusTarget] = useState<{ lat: number; lng: number; seq: number } | null>(
    null
  );

  const [formOpen, setFormOpen] = useState(false);
  const [editingItem, setEditingItem] = useState<LeftItem | null>(null);
  const [prefillLocation, setPrefillLocation] = useState<{
    lat: number;
    lng: number;
    placeName: string;
  } | null>(null);

  const [settingsOpen, setSettingsOpen] = useState(false);
  const [lightboxItem, setLightboxItem] = useState<LeftItem | null>(null);
  const [installPrompt, setInstallPrompt] = useState<BeforeInstallPromptEvent | null>(null);

  const isStandalone = useMemo(() => {
    const nav = window.navigator as Navigator & { standalone?: boolean };
    return window.matchMedia('(display-mode: standalone)').matches || nav.standalone === true;
  }, []);

  const isIos = useMemo(() => /iphone|ipad|ipod/i.test(window.navigator.userAgent), []);

  useEffect(() => {
    const onBeforeInstall = (e: Event) => {
      e.preventDefault();
      setInstallPrompt(e as BeforeInstallPromptEvent);
    };
    const onInstalled = () => setInstallPrompt(null);
    window.addEventListener('beforeinstallprompt', onBeforeInstall);
    window.addEventListener('appinstalled', onInstalled);
    return () => {
      window.removeEventListener('beforeinstallprompt', onBeforeInstall);
      window.removeEventListener('appinstalled', onInstalled);
    };
  }, []);

  const handleTriggerInstallPwa = async () => {
    if (!installPrompt) return;
    await installPrompt.prompt();
    await installPrompt.userChoice;
    setInstallPrompt(null);
  };

  const t = useMemo(() => tFor(lang), [lang]);

  const refreshItems = useCallback(async () => {
    const all = await getAllItems();
    setItems(all);
    setLoaded(true);
  }, []);

  useEffect(() => {
    refreshItems();
  }, [refreshItems]);

  const handleChangeLang = (next: Language) => {
    setLang(next);
    saveLanguage(next);
    document.documentElement.lang = next;
  };

  const handleChangeMapStyle = (next: MapStyle) => {
    setMapStyle(next);
    saveMapStyle(next);
  };

  const handleToggleMapStyle = () => {
    handleChangeMapStyle(mapStyle === 'mono' ? 'color' : 'mono');
  };

  // Distinct cities/places for quick filter chips
  const uniquePlaces = useMemo(() => {
    const map = new Map<string, string>();
    for (const item of items) {
      const normalized = item.placeName.trim();
      if (!normalized) continue;
      const key = normalized.toLowerCase();
      if (!map.has(key)) map.set(key, normalized);
    }
    return Array.from(map.values()).sort((a, b) => a.localeCompare(b));
  }, [items]);

  // Filtered items shared by both List and Map
  const filteredItems = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return items.filter((item) => {
      if (statusFilter !== 'all' && item.status !== statusFilter) return false;
      if (placeFilter !== 'ALL' && item.placeName.trim().toLowerCase() !== placeFilter.toLowerCase()) {
        return false;
      }
      if (!q) return true;
      return (
        item.name.toLowerCase().includes(q) ||
        item.placeName.toLowerCase().includes(q) ||
        item.note.toLowerCase().includes(q) ||
        (item.address && item.address.toLowerCase().includes(q))
      );
    });
  }, [items, statusFilter, placeFilter, searchQuery]);

  const activeTotal = useMemo(
    () => items.filter((i) => i.status === 'active').length,
    [items]
  );

  const handleOpenAdd = (loc?: { lat: number; lng: number; placeName: string }) => {
    setEditingItem(null);
    setPrefillLocation(loc ?? null);
    setFormOpen(true);
  };

  const handleOpenEdit = (item: LeftItem) => {
    setEditingItem(item);
    setPrefillLocation(null);
    setFormOpen(true);
  };

  const sortItems = useCallback((list: LeftItem[]) => {
    return [...list].sort((a, b) => {
      if (a.status !== b.status) return a.status === 'active' ? -1 : 1;
      return b.createdAt.localeCompare(a.createdAt);
    });
  }, []);

  const handleSaveItem = useCallback(async (item: LeftItem) => {
    setItems((prev) => sortItems([item, ...prev.filter((i) => i.id !== item.id)]));
    setHighlightedItemId(item.id);
    setFocusTarget({ lat: item.lat, lng: item.lng, seq: Date.now() });
    if (statusFilter === 'taken' && item.status === 'active') {
      setStatusFilter('active');
    }
    await saveItem(item);
  }, [sortItems, statusFilter]);

  const handleQuantityDelta = useCallback(async (item: LeftItem, delta: number) => {
    const nextQty = Math.max(1, item.quantity + delta);
    if (nextQty === item.quantity) return;
    const updated: LeftItem = {
      ...item,
      quantity: nextQty,
      updatedAt: new Date().toISOString(),
    };
    setItems((prev) => prev.map((i) => (i.id === item.id ? updated : i)));
    await saveItem(updated);
  }, []);

  const handleToggleStatus = useCallback(async (item: LeftItem) => {
    const nextStatus = item.status === 'active' ? 'taken' : 'active';
    const now = new Date().toISOString();
    const updated: LeftItem = {
      ...item,
      status: nextStatus,
      takenAt: nextStatus === 'taken' ? now : undefined,
      updatedAt: now,
    };
    setItems((prev) => sortItems(prev.map((i) => (i.id === item.id ? updated : i))));
    await saveItem(updated);
  }, [sortItems]);

  const handleDeleteItem = useCallback(async (item: LeftItem) => {
    if (!window.confirm(t.deleteConfirm)) return;
    setItems((prev) => prev.filter((i) => i.id !== item.id));
    await deleteItem(item.id);
  }, [t.deleteConfirm]);

  const handleShowOnMap = (item: LeftItem) => {
    setActiveTab('map');
    setHighlightedItemId(item.id);
    const clusters = buildClusters(filteredItems);
    const ownerCluster = clusters.find((c) => c.items.some((i) => i.id === item.id));
    setSelectedClusterKey(ownerCluster ? ownerCluster.key : null);
    setFocusTarget({ lat: item.lat, lng: item.lng, seq: Date.now() });
  };

  const handleImportItems = async (incoming: LeftItem[]) => {
    const count = await importItemsMerge(incoming);
    await refreshItems();
    return count;
  };

  const handleClearArchive = async () => {
    await clearTakenItems();
    await refreshItems();
  };

  const renderFilterBar = () => (
    <div className="filters-stack">
      {/* Search box */}
      <div className="search-field">
        <Search size={15} className="search-field__icon" />
        <input
          type="search"
          className="search-field__input"
          value={searchQuery}
          onChange={(e) => setSearchQuery(e.target.value)}
          placeholder={t.searchPlaceholder}
        />
        {searchQuery && (
          <button
            type="button"
            className="search-field__clear"
            onClick={() => setSearchQuery('')}
            aria-label="Clear search"
          >
            <X size={14} />
          </button>
        )}
      </div>

      {/* Status segmented tabs */}
      <div className="status-tabs">
        {(['active', 'taken', 'all'] as StatusFilter[]).map((st) => (
          <button
            key={st}
            type="button"
            className={`status-tab ${statusFilter === st ? 'status-tab--active' : ''}`}
            onClick={() => setStatusFilter(st)}
          >
            {st === 'active' ? t.filterActive : st === 'taken' ? t.filterTaken : t.filterAll}
          </button>
        ))}
      </div>

      {/* City / Place filter chips */}
      {uniquePlaces.length > 1 && (
        <div className="place-chips" role="list">
          <button
            type="button"
            className={`chip-sm ${placeFilter === 'ALL' ? 'chip-sm--active' : ''}`}
            onClick={() => setPlaceFilter('ALL')}
          >
            {t.allPlaces}
          </button>
          {uniquePlaces.map((place) => (
            <button
              key={place}
              type="button"
              className={`chip-sm ${placeFilter === place ? 'chip-sm--active' : ''}`}
              onClick={() => setPlaceFilter(placeFilter === place ? 'ALL' : place)}
            >
              {place}
            </button>
          ))}
        </div>
      )}
    </div>
  );

  const renderItemList = () => {
    if (!loaded) return null;

    if (items.length === 0) {
      return (
        <div className="empty-state">
          <HalftoneEmptyIllustration />
          <h3>{t.noItemsTitle}</h3>
          <p>{t.noItemsHint}</p>
          <button type="button" className="btn-ink" onClick={() => handleOpenAdd()}>
            <Plus size={16} />
            <span>{t.addItem}</span>
          </button>
        </div>
      );
    }

    if (filteredItems.length === 0) {
      return (
        <div className="empty-state empty-state--compact">
          <h3>{t.noResultsTitle}</h3>
          <p>{t.noResultsHint}</p>
        </div>
      );
    }

    return (
      <div className="items-feed">
        {filteredItems.map((item) => (
          <ItemCard
            key={item.id}
            item={item}
            t={t}
            isHighlighted={item.id === highlightedItemId}
            onQuantityDelta={handleQuantityDelta}
            onToggleStatus={handleToggleStatus}
            onEdit={handleOpenEdit}
            onDelete={handleDeleteItem}
            onShowOnMap={handleShowOnMap}
            onOpenPhoto={setLightboxItem}
          />
        ))}
      </div>
    );
  };

  return (
    <div className="app-shell">
      {/* Top architectural header */}
      <header className="topbar">
        <div className="topbar__brand">
          <HalftoneOrb size={28} />
          <div className="topbar__brand-text">
            <span className="topbar__name">{t.appName}</span>
            <span className="topbar__sub">{t.activeCount(activeTotal)}</span>
          </div>
        </div>

        <div className="topbar__actions">
          <button
            type="button"
            className="lang-toggle"
            onClick={() => handleChangeLang(lang === 'pl' ? 'en' : 'pl')}
            title="PL / EN"
          >
            <span className={lang === 'pl' ? 'active' : ''}>PL</span>
            <span className="lang-toggle__sep">/</span>
            <span className={lang === 'en' ? 'active' : ''}>EN</span>
          </button>

          {installPrompt && (
            <button
              type="button"
              className="topbar__icon-btn"
              onClick={handleTriggerInstallPwa}
              aria-label={t.installApp}
              title={t.installApp}
            >
              <Smartphone size={17} />
            </button>
          )}

          <button
            type="button"
            className="topbar__icon-btn"
            onClick={() => setSettingsOpen(true)}
            aria-label={t.settingsTitle}
            title={t.settingsTitle}
          >
            <Settings size={17} />
          </button>
        </div>
      </header>

      {/* Main split workspace: sidebar on desktop, tab-switched on mobile */}
      <main className="workspace">
        <aside className={`sidebar-panel ${activeTab === 'list' ? 'sidebar-panel--mobile-open' : ''}`}>
          <div className="sidebar-panel__filters">
            <button
              type="button"
              className="btn-ink sidebar__desktop-add"
              onClick={() => handleOpenAdd()}
            >
              <Plus size={16} />
              <span>{t.addItem}</span>
            </button>
            {renderFilterBar()}
          </div>
          <div className="sidebar-panel__scroll">{renderItemList()}</div>
        </aside>

        <section className={`map-panel ${activeTab === 'map' ? 'map-panel--mobile-open' : ''}`}>
          {/* Mobile floating search/filter strip on top of map */}
          <div className="mobile-map-overlay">{renderFilterBar()}</div>

          <MapView
            items={filteredItems}
            mapStyle={mapStyle}
            onToggleMapStyle={handleToggleMapStyle}
            selectedClusterKey={selectedClusterKey}
            onSelectClusterKey={setSelectedClusterKey}
            focusTarget={focusTarget}
            t={t}
            onQuantityDelta={handleQuantityDelta}
            onToggleStatus={handleToggleStatus}
            onEdit={handleOpenEdit}
            onDelete={handleDeleteItem}
            onOpenPhoto={setLightboxItem}
            onAddAtLocation={(loc) => handleOpenAdd(loc)}
          />
        </section>
      </main>

      {/* Mobile bottom architectural dock */}
      <nav className="mobile-dock" aria-label="Navigation">
        <button
          type="button"
          className={`dock-btn ${activeTab === 'map' ? 'dock-btn--active' : ''}`}
          onClick={() => setActiveTab('map')}
        >
          <MapIcon size={18} />
          <span>{t.mapTab}</span>
        </button>

        <button
          type="button"
          className="dock-add"
          onClick={() => handleOpenAdd()}
          aria-label={t.addItem}
        >
          <Plus size={20} strokeWidth={2.4} />
          <span>{t.addItem}</span>
        </button>

        <button
          type="button"
          className={`dock-btn ${activeTab === 'list' ? 'dock-btn--active' : ''}`}
          onClick={() => setActiveTab('list')}
        >
          <ListIcon size={18} />
          <span>
            {t.listTab} ({filteredItems.length})
          </span>
        </button>
      </nav>

      {/* Lazy-loaded Modals (zero initial parse cost) */}
      <Suspense fallback={null}>
        {formOpen && (
          <ItemFormModal
            isOpen={formOpen}
            editingItem={editingItem}
            prefillLocation={prefillLocation}
            existingItems={items}
            lang={lang}
            mapStyle={mapStyle}
            t={t}
            onClose={() => setFormOpen(false)}
            onSave={handleSaveItem}
          />
        )}

        {settingsOpen && (
          <SettingsModal
            isOpen={settingsOpen}
            lang={lang}
            mapStyle={mapStyle}
            items={items}
            t={t}
            canInstallPwa={Boolean(installPrompt)}
            isStandalone={isStandalone}
            isIos={isIos}
            onTriggerInstallPwa={handleTriggerInstallPwa}
            onChangeLang={handleChangeLang}
            onChangeMapStyle={handleChangeMapStyle}
            onImportItems={handleImportItems}
            onClearArchive={handleClearArchive}
            onClose={() => setSettingsOpen(false)}
          />
        )}

        {lightboxItem && (
          <Lightbox item={lightboxItem} t={t} onClose={() => setLightboxItem(null)} />
        )}
      </Suspense>
    </div>
  );
};

export default App;
