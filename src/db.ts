import { Language, LeftItem, MapStyle } from './types';

const DB_NAME = 'LeftHereDB';
const DB_VERSION = 1;
const STORE_NAME = 'items';

const PREF_LANG_KEY = 'lefthere_lang';
const PREF_MAP_STYLE_KEY = 'lefthere_map_style';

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

export async function importItemsMerge(incoming: LeftItem[]): Promise<number> {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    const store = tx.objectStore(STORE_NAME);
    let count = 0;
    for (const raw of incoming) {
      if (raw && typeof raw.id === 'string' && typeof raw.name === 'string' && typeof raw.lat === 'number' && typeof raw.lng === 'number') {
        const sanitized: LeftItem = {
          id: raw.id,
          name: raw.name,
          quantity: Math.max(1, Number(raw.quantity) || 1),
          note: typeof raw.note === 'string' ? raw.note : '',
          dateLeft: typeof raw.dateLeft === 'string' ? raw.dateLeft : new Date().toISOString().slice(0, 10),
          status: raw.status === 'taken' ? 'taken' : 'active',
          takenAt: typeof raw.takenAt === 'string' ? raw.takenAt : undefined,
          placeName: typeof raw.placeName === 'string' ? raw.placeName : 'Unknown',
          address: typeof raw.address === 'string' ? raw.address : undefined,
          lat: raw.lat,
          lng: raw.lng,
          photoDataUrl: typeof raw.photoDataUrl === 'string' ? raw.photoDataUrl : undefined,
          thumbDataUrl: typeof raw.thumbDataUrl === 'string' ? raw.thumbDataUrl : undefined,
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

export async function clearTakenItems(): Promise<void> {
  const items = await getAllItems();
  const takenIds = items.filter((i) => i.status === 'taken').map((i) => i.id);
  if (takenIds.length === 0) return;
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    const store = tx.objectStore(STORE_NAME);
    for (const id of takenIds) {
      store.delete(id);
    }
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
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
