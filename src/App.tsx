import React, { Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Map as MapIcon,
  List as ListIcon,
  Plus,
  Search,
  Settings,
  X,
  Smartphone,
  Users,
  Eye,
  ChevronDown,
} from 'lucide-react';
import {
  ActiveTab,
  Language,
  LeftItem,
  MapStyle,
  PendingInvite,
  SharedMapConfig,
  StatusFilter,
} from './types';
import { tFor } from './i18n';
import {
  clearTakenItems,
  deleteItem,
  deleteItemsByMapId,
  getAllItems,
  importItemsMerge,
  loadActiveMapId,
  loadLanguage,
  loadMapStyle,
  loadSharedMaps,
  loadTombstones,
  loadUserName,
  recordTombstone,
  saveActiveMapId,
  saveItem,
  saveLanguage,
  saveMapStyle,
  saveSharedMaps,
  saveUserName,
} from './db';
import { HalftoneEmptyIllustration, HalftoneOrb } from './components/HalftoneArtwork';
import { MapView, buildClusters } from './components/MapView';
import { ItemCard } from './components/ItemCard';
import { safeRandomId } from './imageUtils';
import type { SharedRoomClient } from './sync/relaySync';

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

const ItemFormModal = lazy(() =>
  import('./components/ItemFormModal').then((m) => ({ default: m.ItemFormModal }))
);
const SettingsModal = lazy(() =>
  import('./components/SettingsModal').then((m) => ({ default: m.SettingsModal }))
);
const Lightbox = lazy(() =>
  import('./components/Lightbox').then((m) => ({ default: m.Lightbox }))
);
const ShareMapModal = lazy(() =>
  import('./components/ShareMapModal').then((m) => ({ default: m.ShareMapModal }))
);
const JoinMapModal = lazy(() =>
  import('./components/JoinMapModal').then((m) => ({ default: m.JoinMapModal }))
);

function parseUrlInviteQuick(): PendingInvite | null {
  const params = new URLSearchParams(window.location.search);
  const join = params.get('join');
  const view = params.get('view');
  const mapName = params.get('name') || undefined;
  if (join && join.replace(/[^A-Za-z0-9]/g, '').length >= 6) {
    return { role: 'editor', editCode: join.trim(), mapName };
  }
  if (view && view.includes('.')) {
    const [pubKey, readKeyB64] = view.split('.');
    if (pubKey && /^[0-9a-f]{64}$/i.test(pubKey) && readKeyB64 && readKeyB64.length >= 40) {
      return { role: 'viewer', pubKey: pubKey.toLowerCase(), readKeyB64, mapName };
    }
  }
  return null;
}

export const App: React.FC = () => {
  const [items, setItems] = useState<LeftItem[]>([]);
  const [loaded, setLoaded] = useState(false);

  const [lang, setLang] = useState<Language>(() => loadLanguage());
  const [mapStyle, setMapStyle] = useState<MapStyle>(() => loadMapStyle());
  const [activeTab, setActiveTab] = useState<ActiveTab>('map');

  // Shared maps state
  const [sharedMaps, setSharedMaps] = useState<SharedMapConfig[]>(() => loadSharedMaps());
  const [activeMapId, setActiveMapId] = useState<string>(() => {
    const saved = loadActiveMapId();
    if (saved === 'local') return 'local';
    const exists = loadSharedMaps().some((m) => m.id === saved);
    return exists ? saved : 'local';
  });
  const [userName, setUserName] = useState<string>(() => loadUserName());
  const [syncConnected, setSyncConnected] = useState(0);
  const [syncTotal, setSyncTotal] = useState(5);
  const [shareOpen, setShareOpen] = useState(false);
  const [pendingInvite, setPendingInvite] = useState<PendingInvite | null>(() =>
    parseUrlInviteQuick()
  );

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

  const roomClientRef = useRef<SharedRoomClient | null>(null);
  const itemsRef = useRef<LeftItem[]>([]);
  itemsRef.current = items;

  const activeSharedMap = useMemo(
    () => sharedMaps.find((m) => m.id === activeMapId) ?? null,
    [sharedMaps, activeMapId]
  );
  const isReadOnly = activeSharedMap?.role === 'viewer';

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

  const sortItems = useCallback((list: LeftItem[]) => {
    return [...list].sort((a, b) => {
      if (a.status !== b.status) return a.status === 'active' ? -1 : 1;
      return b.createdAt.localeCompare(a.createdAt);
    });
  }, []);

  const refreshItems = useCallback(async () => {
    const all = await getAllItems();
    setItems(all);
    setLoaded(true);
  }, []);

  useEffect(() => {
    refreshItems();
  }, [refreshItems]);

  const pendingInitialPublishRef = useRef<{ mapId: string; metaName: string; items: LeftItem[] } | null>(null);

  // Connect to encrypted relays whenever a shared map is active (lazy-loaded!)
  useEffect(() => {
    if (!activeSharedMap) {
      roomClientRef.current?.stop();
      roomClientRef.current = null;
      setSyncConnected(0);
      return;
    }

    let canceled = false;
    let client: SharedRoomClient | null = null;

    import('./sync/relaySync').then(async ({ SharedRoomClient: ClientClass }) => {
      if (canceled) return;
      client = new ClientClass(activeSharedMap, {
        onStatusChange: (connected, total) => {
          if (canceled) return;
          setSyncConnected(connected);
          setSyncTotal(total);
        },
        onRemoteItem: async (remoteItem) => {
          if (canceled) return;
          const tombstones = loadTombstones();
          const deletedAt = tombstones[remoteItem.id];
          if (deletedAt && deletedAt >= remoteItem.updatedAt) return;

          const existing = itemsRef.current.find((i) => i.id === remoteItem.id);
          if (existing && existing.updatedAt >= remoteItem.updatedAt) return;

          setItems((prev) =>
            sortItems([remoteItem, ...prev.filter((i) => i.id !== remoteItem.id)])
          );
          await saveItem(remoteItem);
        },
        onRemoteDelete: async (itemId, updatedAt) => {
          if (canceled) return;
          const existing = itemsRef.current.find((i) => i.id === itemId);
          if (existing && existing.updatedAt > updatedAt) return;

          recordTombstone(itemId, updatedAt);
          setItems((prev) => prev.filter((i) => i.id !== itemId));
          await deleteItem(itemId);
        },
        onRemoteMapName: (remoteName) => {
          if (canceled || !remoteName) return;
          setSharedMaps((prev) => {
            const target = prev.find((m) => m.id === activeSharedMap.id);
            if (!target || target.name === remoteName) return prev;
            const next = prev.map((m) =>
              m.id === activeSharedMap.id ? { ...m, name: remoteName } : m
            );
            saveSharedMaps(next);
            return next;
          });
        },
      });
      roomClientRef.current = client;
      await client.start();

      // Queue any newly created map metadata & copied items into this live client's outbox immediately
      const pending = pendingInitialPublishRef.current;
      if (pending && pending.mapId === activeSharedMap.id) {
        pendingInitialPublishRef.current = null;
        await client.publishMapMeta(pending.metaName);
        for (const item of pending.items) {
          await client.publishItem(item);
        }
      }
    });

    return () => {
      canceled = true;
      client?.stop();
      if (roomClientRef.current === client) {
        roomClientRef.current = null;
      }
    };
  }, [activeSharedMap?.id, activeSharedMap?.role, sortItems]);

  const handleSelectMap = useCallback((nextMapId: string) => {
    setActiveMapId(nextMapId);
    saveActiveMapId(nextMapId);
    setSelectedClusterKey(null);
    setHighlightedItemId(null);
    setPlaceFilter('ALL');
    setSearchQuery('');
  }, []);

  const handleCreateSharedMap = useCallback(
    async (opts: { name: string; myName: string; copyLocal: boolean }) => {
      const { generateInviteCode, deriveRoomKeysFromEditCode } = await import('./sync/relaySync');
      const code = generateInviteCode();
      const derived = await deriveRoomKeysFromEditCode(code);

      if (opts.myName) {
        setUserName(opts.myName);
        saveUserName(opts.myName);
      }

      const newMap: SharedMapConfig = {
        id: derived.pubKey,
        name: opts.name,
        role: 'editor',
        pubKey: derived.pubKey,
        readKeyB64: derived.readKeyB64,
        editCode: derived.formattedCode,
        myName: opts.myName,
        createdAt: new Date().toISOString(),
      };

      const copied: LeftItem[] = [];
      if (opts.copyLocal) {
        const localItems = itemsRef.current.filter((i) => (i.mapId || 'local') === 'local');
        for (const src of localItems) {
          const clone: LeftItem = {
            ...src,
            id: safeRandomId(),
            mapId: newMap.id,
            addedBy: opts.myName || src.addedBy,
            updatedAt: new Date().toISOString(),
          };
          copied.push(clone);
          await saveItem(clone);
        }
        if (copied.length > 0) {
          setItems((prev) => sortItems([...copied, ...prev]));
        }
      }

      pendingInitialPublishRef.current = {
        mapId: newMap.id,
        metaName: newMap.name,
        items: copied,
      };

      const nextMaps = [newMap, ...sharedMaps.filter((m) => m.id !== newMap.id)];
      setSharedMaps(nextMaps);
      saveSharedMaps(nextMaps);
      handleSelectMap(newMap.id);
    },
    [sharedMaps, handleSelectMap, sortItems]
  );

  const handleJoinFromInvite = useCallback(
    async (invite: PendingInvite, myName: string) => {
      const { deriveRoomKeysFromEditCode } = await import('./sync/relaySync');
      if (myName) {
        setUserName(myName);
        saveUserName(myName);
      }

      let config: SharedMapConfig;
      if (invite.role === 'editor' && invite.editCode) {
        const derived = await deriveRoomKeysFromEditCode(invite.editCode);
        config = {
          id: derived.pubKey,
          name: invite.mapName || t.sharedBadge,
          role: 'editor',
          pubKey: derived.pubKey,
          readKeyB64: derived.readKeyB64,
          editCode: derived.formattedCode,
          myName,
          createdAt: new Date().toISOString(),
        };
      } else if (invite.pubKey && invite.readKeyB64) {
        config = {
          id: invite.pubKey,
          name: invite.mapName || t.sharedBadge,
          role: 'viewer',
          pubKey: invite.pubKey,
          readKeyB64: invite.readKeyB64,
          myName,
          createdAt: new Date().toISOString(),
        };
      } else {
        return;
      }

      setSharedMaps((prev) => {
        const existing = prev.find((m) => m.id === config.id);
        // If user already had editor access to this same map, preserve editor role
        const merged: SharedMapConfig =
          existing?.role === 'editor' && config.role === 'viewer'
            ? { ...existing, myName: myName || existing.myName }
            : config;
        const next = [merged, ...prev.filter((m) => m.id !== merged.id)];
        saveSharedMaps(next);
        return next;
      });

      // Clean ?join= / ?view= from address bar so refresh doesn't re-open invite prompt
      if (window.location.search) {
        window.history.replaceState({}, '', window.location.pathname);
      }
      setPendingInvite(null);
      setShareOpen(false);
      handleSelectMap(config.id);
    },
    [t.sharedBadge, handleSelectMap]
  );

  const handleLeaveSharedMap = useCallback(
    async (mapId: string) => {
      const next = sharedMaps.filter((m) => m.id !== mapId);
      setSharedMaps(next);
      saveSharedMaps(next);
      setItems((prev) => prev.filter((i) => (i.mapId || 'local') !== mapId));
      await deleteItemsByMapId(mapId);
      if (activeMapId === mapId) {
        handleSelectMap('local');
      }
    },
    [sharedMaps, activeMapId, handleSelectMap]
  );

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

  // Items belonging ONLY to the currently selected map (private or shared)
  const currentMapItems = useMemo(
    () => items.filter((i) => (i.mapId || 'local') === activeMapId),
    [items, activeMapId]
  );

  const localItemCount = useMemo(
    () => items.filter((i) => (i.mapId || 'local') === 'local').length,
    [items]
  );

  // Distinct cities/places for quick filter chips
  const uniquePlaces = useMemo(() => {
    const map = new Map<string, string>();
    for (const item of currentMapItems) {
      const normalized = item.placeName.trim();
      if (!normalized) continue;
      const key = normalized.toLowerCase();
      if (!map.has(key)) map.set(key, normalized);
    }
    return Array.from(map.values()).sort((a, b) => a.localeCompare(b));
  }, [currentMapItems]);

  // Filtered items shared by both List and Map
  const filteredItems = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return currentMapItems.filter((item) => {
      if (statusFilter !== 'all' && item.status !== statusFilter) return false;
      if (
        placeFilter !== 'ALL' &&
        item.placeName.trim().toLowerCase() !== placeFilter.toLowerCase()
      ) {
        return false;
      }
      if (!q) return true;
      return (
        item.name.toLowerCase().includes(q) ||
        item.placeName.toLowerCase().includes(q) ||
        item.note.toLowerCase().includes(q) ||
        (item.addedBy && item.addedBy.toLowerCase().includes(q)) ||
        (item.address && item.address.toLowerCase().includes(q))
      );
    });
  }, [currentMapItems, statusFilter, placeFilter, searchQuery]);

  const activeTotal = useMemo(
    () => currentMapItems.filter((i) => i.status === 'active').length,
    [currentMapItems]
  );

  const handleOpenAdd = (loc?: { lat: number; lng: number; placeName: string }) => {
    if (isReadOnly) return;
    setEditingItem(null);
    setPrefillLocation(loc ?? null);
    setFormOpen(true);
  };

  const handleOpenEdit = (item: LeftItem) => {
    if (isReadOnly) return;
    setEditingItem(item);
    setPrefillLocation(null);
    setFormOpen(true);
  };

  const handleSaveItem = useCallback(
    async (item: LeftItem) => {
      if (isReadOnly) return;
      const stamped: LeftItem = {
        ...item,
        mapId: activeMapId,
        addedBy:
          activeMapId !== 'local'
            ? item.addedBy || activeSharedMap?.myName || userName || undefined
            : item.addedBy,
      };
      setItems((prev) => sortItems([stamped, ...prev.filter((i) => i.id !== stamped.id)]));
      setHighlightedItemId(stamped.id);
      setFocusTarget({ lat: stamped.lat, lng: stamped.lng, seq: Date.now() });
      if (statusFilter === 'taken' && stamped.status === 'active') {
        setStatusFilter('active');
      }
      await saveItem(stamped);
      if (activeMapId !== 'local') {
        roomClientRef.current?.publishItem(stamped);
      }
    },
    [isReadOnly, activeMapId, activeSharedMap?.myName, userName, sortItems, statusFilter]
  );

  const handleQuantityDelta = useCallback(
    async (item: LeftItem, delta: number) => {
      if (isReadOnly) return;
      const nextQty = Math.max(1, item.quantity + delta);
      if (nextQty === item.quantity) return;
      const updated: LeftItem = {
        ...item,
        quantity: nextQty,
        updatedAt: new Date().toISOString(),
      };
      setItems((prev) => prev.map((i) => (i.id === item.id ? updated : i)));
      await saveItem(updated);
      if ((updated.mapId || 'local') !== 'local') {
        roomClientRef.current?.publishItem(updated);
      }
    },
    [isReadOnly]
  );

  const handleToggleStatus = useCallback(
    async (item: LeftItem) => {
      if (isReadOnly) return;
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
      if ((updated.mapId || 'local') !== 'local') {
        roomClientRef.current?.publishItem(updated);
      }
    },
    [isReadOnly, sortItems]
  );

  const handleDeleteItem = useCallback(
    async (item: LeftItem) => {
      if (isReadOnly) return;
      if (!window.confirm(t.deleteConfirm)) return;
      const now = new Date().toISOString();
      setItems((prev) => prev.filter((i) => i.id !== item.id));
      await deleteItem(item.id);
      if ((item.mapId || 'local') !== 'local') {
        recordTombstone(item.id, now);
        roomClientRef.current?.publishDelete(item.id, now);
      }
    },
    [isReadOnly, t.deleteConfirm]
  );

  const handleShowOnMap = (item: LeftItem) => {
    setActiveTab('map');
    setHighlightedItemId(item.id);
    const clusters = buildClusters(filteredItems);
    const ownerCluster = clusters.find((c) => c.items.some((i) => i.id === item.id));
    setSelectedClusterKey(ownerCluster ? ownerCluster.key : null);
    setFocusTarget({ lat: item.lat, lng: item.lng, seq: Date.now() });
  };

  const handleImportItems = async (incoming: LeftItem[]) => {
    const count = await importItemsMerge(incoming, activeMapId);
    await refreshItems();
    return count;
  };

  const handleClearArchive = async () => {
    if (isReadOnly) return;
    const removed = await clearTakenItems(activeMapId);
    const now = new Date().toISOString();
    setItems((prev) =>
      prev.filter((i) => !(i.status === 'taken' && (i.mapId || 'local') === activeMapId))
    );
    if (activeMapId !== 'local') {
      for (const item of removed) {
        recordTombstone(item.id, now);
        roomClientRef.current?.publishDelete(item.id, now);
      }
    }
  };

  const renderFilterBar = () => (
    <div className="filters-stack">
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

    if (currentMapItems.length === 0) {
      return (
        <div className="empty-state">
          <HalftoneEmptyIllustration />
          <h3>{t.noItemsTitle}</h3>
          <p>{t.noItemsHint}</p>
          {!isReadOnly && (
            <button type="button" className="btn-ink" onClick={() => handleOpenAdd()}>
              <Plus size={16} />
              <span>{t.addItem}</span>
            </button>
          )}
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
            readOnly={isReadOnly}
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
        <button
          type="button"
          className="topbar__brand topbar__brand-btn"
          onClick={() => setShareOpen(true)}
          title={t.shareBtnTitle}
        >
          <HalftoneOrb size={28} />
          <div className="topbar__brand-text">
            <span className="topbar__name">{t.appName}</span>
            <span className="topbar__sub">
              {activeSharedMap ? (
                <>
                  <span className={`live-dot ${syncConnected > 0 ? 'live-dot--on' : ''}`} />
                  <span className="topbar__map-label">{activeSharedMap.name}</span>
                  <span>· {String(activeTotal).padStart(2, '0')}</span>
                  <ChevronDown size={10} />
                </>
              ) : (
                <>
                  <span>{t.activeCount(activeTotal)}</span>
                  {sharedMaps.length > 0 && <ChevronDown size={10} />}
                </>
              )}
            </span>
          </div>
        </button>

        <div className="topbar__actions">
          <button
            type="button"
            className={`topbar__icon-btn ${activeSharedMap ? 'topbar__icon-btn--shared' : ''}`}
            onClick={() => setShareOpen(true)}
            aria-label={t.shareBtnTitle}
            title={t.shareBtnTitle}
          >
            <Users size={17} />
          </button>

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
            {isReadOnly ? (
              <div className="readonly-banner">
                <Eye size={14} />
                <span>{t.readOnlyBanner}</span>
              </div>
            ) : (
              <button
                type="button"
                className="btn-ink sidebar__desktop-add"
                onClick={() => handleOpenAdd()}
              >
                <Plus size={16} />
                <span>{t.addItem}</span>
              </button>
            )}
            {renderFilterBar()}
          </div>
          <div className="sidebar-panel__scroll">{renderItemList()}</div>
        </aside>

        <section className={`map-panel ${activeTab === 'map' ? 'map-panel--mobile-open' : ''}`}>
          <div className="mobile-map-overlay">{renderFilterBar()}</div>

          <MapView
            items={filteredItems}
            mapStyle={mapStyle}
            onToggleMapStyle={handleToggleMapStyle}
            selectedClusterKey={selectedClusterKey}
            onSelectClusterKey={setSelectedClusterKey}
            focusTarget={focusTarget}
            readOnly={isReadOnly}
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

        {isReadOnly ? (
          <div className="dock-readonly">
            <Eye size={15} />
            <span>{t.readOnlyBanner}</span>
          </div>
        ) : (
          <button
            type="button"
            className="dock-add"
            onClick={() => handleOpenAdd()}
            aria-label={t.addItem}
          >
            <Plus size={20} strokeWidth={2.4} />
            <span>{t.addItem}</span>
          </button>
        )}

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
        {formOpen && !isReadOnly && (
          <ItemFormModal
            isOpen={formOpen}
            editingItem={editingItem}
            prefillLocation={prefillLocation}
            existingItems={currentMapItems}
            lang={lang}
            mapStyle={mapStyle}
            t={t}
            onClose={() => setFormOpen(false)}
            onSave={handleSaveItem}
          />
        )}

        {shareOpen && (
          <ShareMapModal
            isOpen={shareOpen}
            sharedMaps={sharedMaps}
            activeMapId={activeMapId}
            localItemCount={localItemCount}
            userName={userName}
            syncConnected={syncConnected}
            syncTotal={syncTotal}
            t={t}
            onSelectMap={handleSelectMap}
            onCreateSharedMap={handleCreateSharedMap}
            onJoinFromInvite={handleJoinFromInvite}
            onLeaveSharedMap={handleLeaveSharedMap}
            onRefreshSync={() => roomClientRef.current?.refresh()}
            onClose={() => setShareOpen(false)}
          />
        )}

        {pendingInvite && (
          <JoinMapModal
            invite={pendingInvite}
            defaultName={userName}
            t={t}
            onAccept={handleJoinFromInvite}
            onDismiss={() => {
              if (window.location.search) {
                window.history.replaceState({}, '', window.location.pathname);
              }
              setPendingInvite(null);
            }}
          />
        )}

        {settingsOpen && (
          <SettingsModal
            isOpen={settingsOpen}
            lang={lang}
            mapStyle={mapStyle}
            items={currentMapItems}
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
