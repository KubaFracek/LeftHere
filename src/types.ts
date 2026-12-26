export type Language = 'pl' | 'en';
export type ItemStatus = 'active' | 'taken';
export type StatusFilter = 'active' | 'taken' | 'all';
export type MapStyle = 'mono' | 'color';
export type ActiveTab = 'map' | 'list';

export interface LeftItem {
  id: string;
  name: string;
  quantity: number;
  note: string;
  dateLeft: string; // YYYY-MM-DD
  status: ItemStatus;
  takenAt?: string;
  placeName: string;
  address?: string;
  lat: number;
  lng: number;
  photoDataUrl?: string;
  thumbDataUrl?: string;
  createdAt: string;
  updatedAt: string;
}

export interface PlaceSuggestion {
  id: string;
  shortName: string;
  /** Highlighted disambiguation badge, e.g. "Powiat białostocki" or "Guangdong" */
  regionBadge?: string;
  /** Full clean administrative hierarchy, e.g. "gm. Supraśl · Powiat białostocki · woj. podlaskie · Polska" */
  subtitle: string;
  /** Two-letter ISO country code, e.g. "PL", "CN", "DE" */
  countryCode?: string;
  /** Raw fuller display string stored in item.address */
  displayName: string;
  lat: number;
  lng: number;
  source: 'open-meteo' | 'nominatim';
}

export interface LocationCluster {
  key: string;
  lat: number;
  lng: number;
  placeName: string;
  items: LeftItem[];
}
