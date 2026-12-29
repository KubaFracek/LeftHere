import { Language, LeftItem, MapStyle, SharedMapConfig } from './types';

const DB_NAME = 'LeftHereDB';
const DB_VERSION = 1;
const STORE_NAME = 'items';

const PREF_LANG_KEY = 'lefthere_lang';
const PREF_MAP_STYLE_KEY = 'lefthere_map_style';
const PREF_SHARED_MAPS_KEY = 'lefthere_shared_maps_v1';
const PREF_ACTIVE_MAP_KEY = 'lefthere_active_map_v1';
const PREF_USER_NAME_KEY = 'lefthere_user_name_v1';
const PREF_TOMBSTONES_KEY = 'lefthere_tombstones_v1';

function openDB(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);

    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        const store = db.createObjectStore(STORE_NAME, { keyPath: 'id' });
        store.createIndex('status', 'status', { unique: false });
        store.createIndex('dateLeft', 'dateLeft', { unique: false });
      }
    };

    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

export async function getAllItems(): Promise<LeftItem[]> {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readonly');
    const store = tx.objectStore(STORE_NAME);
    const req = store.getAll();
    req.onsuccess = () => {
      const items = (req.result as LeftItem[]).sort((a, b) => {
        if (a.status !== b.status) return a.status === 'active' ? -1 : 1;
        return b.createdAt.localeCompare(a.createdAt);
      });
      resolve(items);
    };
    req.onerror = () => reject(req.error);
  });
}

export async function saveItem(item: LeftItem): Promise<void> {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    tx.objectStore(STORE_NAME).put(item);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

export async function deleteItem(id: string): Promise<void> {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    tx.objectStore(STORE_NAME).delete(id);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

export async function deleteItemsByMapId(mapId: string): Promise<void> {
  const items = await getAllItems();
  const targetIds = items.filter((i) => (i.mapId || 'local') === mapId).map((i) => i.id);
  if (targetIds.length === 0) return;
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    const store = tx.objectStore(STORE_NAME);
    for (const id of targetIds) store.delete(id);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

export async function importItemsMerge(incoming: LeftItem[], targetMapId = 'local'): Promise<number> {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    const store = tx.objectStore(STORE_NAME);
    let count = 0;
    for (const raw of incoming) {
      if (
        raw &&
        typeof raw.id === 'string' &&
        typeof raw.name === 'string' &&
        typeof raw.lat === 'number' &&
        typeof raw.lng === 'number'
      ) {
        const sanitized: LeftItem = {
          id: raw.id,
          mapId: typeof raw.mapId === 'string' ? raw.mapId : targetMapId,
          name: raw.name,
          quantity: Math.max(1, Number(raw.quantity) || 1),
          note: typeof raw.note === 'string' ? raw.note : '',
          dateLeft:
            typeof raw.dateLeft === 'string' ? raw.dateLeft : new Date().toISOString().slice(0, 10),
          status: raw.status === 'taken' ? 'taken' : 'active',
          takenAt: typeof raw.takenAt === 'string' ? raw.takenAt : undefined,
          placeName: typeof raw.placeName === 'string' ? raw.placeName : 'Unknown',
          address: typeof raw.address === 'string' ? raw.address : undefined,
          lat: raw.lat,
          lng: raw.lng,
          photoDataUrl: typeof raw.photoDataUrl === 'string' ? raw.photoDataUrl : undefined,
          thumbDataUrl: typeof raw.thumbDataUrl === 'string' ? raw.thumbDataUrl : undefined,
          addedBy: typeof raw.addedBy === 'string' ? raw.addedBy : undefined,
          createdAt: typeof raw.createdAt === 'string' ? raw.createdAt : new Date().toISOString(),
          updatedAt: typeof raw.updatedAt === 'string' ? raw.updatedAt : new Date().toISOString(),
        };
        store.put(sanitized);
        count++;
      }
    }
    tx.oncomplete = () => resolve(count);
    tx.onerror = () => reject(tx.error);
  });
}

export async function clearTakenItems(mapId = 'local'): Promise<LeftItem[]> {
  const items = await getAllItems();
  const taken = items.filter((i) => i.status === 'taken' && (i.mapId || 'local') === mapId);
  if (taken.length === 0) return [];
  const db = await openDB();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    const store = tx.objectStore(STORE_NAME);
    for (const item of taken) store.delete(item.id);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
  return taken;
}

export function loadLanguage(): Language {
  const saved = localStorage.getItem(PREF_LANG_KEY);
  if (saved === 'pl' || saved === 'en') return saved;
  return navigator.language.toLowerCase().startsWith('en') ? 'en' : 'pl';
}

export function saveLanguage(lang: Language): void {
  localStorage.setItem(PREF_LANG_KEY, lang);
}

export function loadMapStyle(): MapStyle {
  const saved = localStorage.getItem(PREF_MAP_STYLE_KEY);
  if (saved === 'mono' || saved === 'color') return saved;
  return 'mono';
}

export function saveMapStyle(style: MapStyle): void {
  localStorage.setItem(PREF_MAP_STYLE_KEY, style);
}

export function loadSharedMaps(): SharedMapConfig[] {
  try {
    const raw = localStorage.getItem(PREF_SHARED_MAPS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function saveSharedMaps(maps: SharedMapConfig[]): void {
  localStorage.setItem(PREF_SHARED_MAPS_KEY, JSON.stringify(maps));
}

export function loadActiveMapId(): string {
  return localStorage.getItem(PREF_ACTIVE_MAP_KEY) || 'local';
}

export function saveActiveMapId(mapId: string): void {
  localStorage.setItem(PREF_ACTIVE_MAP_KEY, mapId);
}

export function loadUserName(): string {
  return localStorage.getItem(PREF_USER_NAME_KEY) || '';
}

export function saveUserName(name: string): void {
  localStorage.setItem(PREF_USER_NAME_KEY, name);
}

/** Tracks deleted item timestamps per shared map so older relay events never resurrect deleted items */
export function loadTombstones(): Record<string, string> {
  try {
    const raw = localStorage.getItem(PREF_TOMBSTONES_KEY);
    return raw ? (JSON.parse(raw) as Record<string, string>) : {};
  } catch {
    return {};
  }
}

export function recordTombstone(itemId: string, updatedAt: string): void {
  const map = loadTombstones();
  map[itemId] = updatedAt;
  // Cap tombstones map to 500 newest entries
  const entries = Object.entries(map);
  if (entries.length > 500) {
    entries.sort((a, b) => b[1].localeCompare(a[1]));
    const trimmed = Object.fromEntries(entries.slice(0, 500));
    localStorage.setItem(PREF_TOMBSTONES_KEY, JSON.stringify(trimmed));
    return;
  }
  localStorage.setItem(PREF_TOMBSTONES_KEY, JSON.stringify(map));
}
