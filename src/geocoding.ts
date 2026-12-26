import { Language, PlaceSuggestion } from './types';

interface NominatimResult {
  place_id: number;
  display_name: string;
  name?: string;
  lat: string;
  lon: string;
  address?: {
    city?: string;
    town?: string;
    village?: string;
    municipality?: string;
    hamlet?: string;
    suburb?: string;
    state?: string;
    country?: string;
  };
}

function extractShortPlaceName(res: NominatimResult): string {
  const addr = res.address;
  const primary =
    addr?.city ||
    addr?.town ||
    addr?.village ||
    addr?.municipality ||
    addr?.hamlet ||
    res.name ||
    res.display_name.split(',')[0]?.trim();
  return primary || res.display_name.split(',')[0].trim();
}

export async function searchPlaces(
  query: string,
  lang: Language,
  signal?: AbortSignal
): Promise<PlaceSuggestion[]> {
  const trimmed = query.trim();
  if (!trimmed) return [];

  const url = new URL('https://nominatim.openstreetmap.org/search');
  url.searchParams.set('q', trimmed);
  url.searchParams.set('format', 'json');
  url.searchParams.set('addressdetails', '1');
  url.searchParams.set('limit', '6');
  url.searchParams.set('accept-language', lang);

  const response = await fetch(url.toString(), {
    signal,
    headers: {
      Accept: 'application/json',
    },
  });

  if (!response.ok) {
    throw new Error('Geocoding request failed');
  }

  const data = (await response.json()) as NominatimResult[];
  return data.map((item) => ({
    id: String(item.place_id),
    displayName: item.display_name,
    shortName: extractShortPlaceName(item),
    lat: parseFloat(item.lat),
    lng: parseFloat(item.lon),
  }));
}

export async function reverseGeocode(
  lat: number,
  lng: number,
  lang: Language,
  signal?: AbortSignal
): Promise<{ placeName: string; address: string } | null> {
  const url = new URL('https://nominatim.openstreetmap.org/reverse');
  url.searchParams.set('lat', String(lat));
  url.searchParams.set('lon', String(lng));
  url.searchParams.set('format', 'json');
  url.searchParams.set('addressdetails', '1');
  url.searchParams.set('zoom', '14');
  url.searchParams.set('accept-language', lang);

  try {
    const response = await fetch(url.toString(), {
      signal,
      headers: {
        Accept: 'application/json',
      },
    });
    if (!response.ok) return null;
    const data = (await response.json()) as NominatimResult;
    if (!data || !data.display_name) return null;
    return {
      placeName: extractShortPlaceName(data),
      address: data.display_name,
    };
  } catch {
    return null;
  }
}
