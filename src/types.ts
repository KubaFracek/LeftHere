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
  createdAt: string;
  updatedAt: string;
}

export interface PlaceSuggestion {
  id: string;
  displayName: string;
  shortName: string;
  lat: number;
  lng: number;
}

export interface LocationCluster {
  key: string;
  lat: number;
  lng: number;
  placeName: string;
  items: LeftItem[];
}
