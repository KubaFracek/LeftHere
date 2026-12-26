import { Language, PlaceSuggestion } from './types';

interface OpenMeteoResult {
  id: number;
  name: string;
  latitude: number;
  longitude: number;
  feature_code?: string;
  country_code?: string;
  country?: string;
  admin1?: string;
  admin2?: string;
  admin3?: string;
  admin4?: string;
  population?: number;
}

interface OpenMeteoResponse {
  results?: OpenMeteoResult[];
}

interface NominatimResult {
  place_id: number;
  display_name: string;
  name?: string;
  lat: string;
  lon: string;
  addresstype?: string;
  address?: {
    city?: string;
    town?: string;
    village?: string;
    municipality?: string;
    hamlet?: string;
    suburb?: string;
    county?: string;
    state_district?: string;
    state?: string;
    province?: string;
    region?: string;
    country?: string;
    country_code?: string;
    road?: string;
    house_number?: string;
  };
}

const CJK_REGEX = /[\u3400-\u9fff\uf900-\ufaff]/;
const searchCache = new Map<string, PlaceSuggestion[]>();

function cleanLabel(val?: string): string {
  return (val ?? '').trim();
}

function normalizePolishState(state: string, lang: Language): string {
  if (lang === 'pl') {
    return state.replace(/^Województwo\s+/i, 'woj. ');
  }
  return state;
}

function dedupeParts(parts: string[], skipName?: string): string[] {
  const seen = new Set<string>();
  if (skipName) seen.add(skipName.toLowerCase());
  const out: string[] = [];
  for (const raw of parts) {
    const cleaned = raw.trim();
    if (!cleaned) continue;
    const key = cleaned.toLowerCase();
    // Skip redundant duplicates like "Shanghai" + "Shanghai Shi" / "Shanghai Municipality"
    const alreadySimilar = Array.from(seen).some(
      (s) => s === key || (skipName && key === `${skipName.toLowerCase()} shi`)
    );
    if (!alreadySimilar) {
      seen.add(key);
      out.push(cleaned);
    }
  }
  return out;
}

function formatOpenMeteoSuggestion(r: OpenMeteoResult, lang: Language): PlaceSuggestion {
  const cc = r.country_code?.toUpperCase();
  const name = cleanLabel(r.name);
  const a3 = cleanLabel(r.admin3);
  const a2 = cleanLabel(r.admin2);
  const a1 = normalizePolishState(cleanLabel(r.admin1), lang);
  const country = cleanLabel(r.country);

  const parts: string[] = [];
  if (cc === 'PL') {
    if (a3 && a3.toLowerCase() !== name.toLowerCase()) {
      parts.push(lang === 'pl' ? `gm. ${a3}` : a3);
    }
    if (a2) parts.push(a2);
    if (a1) parts.push(a1);
    if (country) parts.push(country);
  } else {
    if (a3 && a3.toLowerCase() !== name.toLowerCase()) parts.push(a3);
    if (a2 && a2.toLowerCase() !== name.toLowerCase()) parts.push(a2);
    if (a1) parts.push(a1);
    if (country) parts.push(country);
  }

  const uniqueParts = dedupeParts(parts, name);
  const subtitle = uniqueParts.join(' · ');

  // Most useful disambiguating badge: powiat in PL, county/province elsewhere
  const regionBadge =
    cc === 'PL'
      ? a2 || a1 || undefined
      : a1 && a1.toLowerCase() !== name.toLowerCase()
        ? a1
        : a2 && a2.toLowerCase() !== name.toLowerCase()
          ? a2
          : undefined;

  return {
    id: `om_${r.id}`,
    shortName: name,
    regionBadge,
    subtitle: subtitle || country || name,
    countryCode: cc,
    displayName: subtitle ? `${name}, ${subtitle}` : name,
    lat: r.latitude,
    lng: r.longitude,
    source: 'open-meteo',
  };
}

function extractNominatimShortName(res: NominatimResult): string {
  const addr = res.address;
  const primary =
    res.name ||
    addr?.village ||
    addr?.town ||
    addr?.city ||
    addr?.hamlet ||
    addr?.municipality ||
    res.display_name.split(',')[0]?.trim();
  return (primary || res.display_name.split(',')[0]).trim();
}

function formatNominatimSuggestion(res: NominatimResult, lang: Language): PlaceSuggestion {
  const addr = res.address;
  const cc = addr?.country_code?.toUpperCase();
  const shortName = extractNominatimShortName(res);

  const road = cleanLabel(addr?.road);
  const house = cleanLabel(addr?.house_number);
  const muni = cleanLabel(addr?.municipality);
  const city = cleanLabel(addr?.city || addr?.town || addr?.village);
  const county = cleanLabel(addr?.county || addr?.state_district);
  const state = normalizePolishState(cleanLabel(addr?.state || addr?.province || addr?.region), lang);
  const country = cleanLabel(addr?.country);

  const parts: string[] = [];
  if (road && road.toLowerCase() !== shortName.toLowerCase()) {
    parts.push(house ? `${road} ${house}` : road);
  }
  if (city && city.toLowerCase() !== shortName.toLowerCase()) parts.push(city);
  if (muni && muni.toLowerCase() !== shortName.toLowerCase()) {
    parts.push(cc === 'PL' && lang === 'pl' && !/^gmina/i.test(muni) ? `gm. ${muni}` : muni);
  }
  if (county) parts.push(county);
  if (state) parts.push(state);
  if (country) parts.push(country);

  const uniqueParts = dedupeParts(parts, shortName);
  const subtitle = uniqueParts.length > 0 ? uniqueParts.join(' · ') : res.display_name;

  const regionBadge =
    cc === 'PL'
      ? county || state || undefined
      : state && state.toLowerCase() !== shortName.toLowerCase()
        ? state
        : county || undefined;

  return {
    id: `nom_${res.place_id}`,
    shortName,
    regionBadge,
    subtitle,
    countryCode: cc,
    displayName: subtitle ? `${shortName}, ${subtitle}` : res.display_name,
    lat: parseFloat(res.lat),
    lng: parseFloat(res.lon),
    source: 'nominatim',
  };
}

async function queryOpenMeteo(
  query: string,
  lang: Language,
  signal?: AbortSignal
): Promise<PlaceSuggestion[]> {
  const url = new URL('https://geocoding-api.open-meteo.com/v1/search');
  url.searchParams.set('name', query);
  url.searchParams.set('count', '12');
  url.searchParams.set('language', lang);
  url.searchParams.set('format', 'json');

  const res = await fetch(url.toString(), { signal });
  if (!res.ok) return [];
  const data = (await res.json()) as OpenMeteoResponse;
  if (!Array.isArray(data.results)) return [];

  // Prefer settlements (PPL*) over airports/stations unless query mentions them
  const settlementFirst = [...data.results].sort((a, b) => {
    const aIsPpl = a.feature_code?.startsWith('PPL') ? 1 : 0;
    const bIsPpl = b.feature_code?.startsWith('PPL') ? 1 : 0;
    return bIsPpl - aIsPpl;
  });

  return settlementFirst.map((r) => formatOpenMeteoSuggestion(r, lang));
}

async function queryNominatim(
  query: string,
  lang: Language,
  signal?: AbortSignal
): Promise<PlaceSuggestion[]> {
  const url = new URL('https://nominatim.openstreetmap.org/search');
  url.searchParams.set('q', query);
  url.searchParams.set('format', 'json');
  url.searchParams.set('addressdetails', '1');
  url.searchParams.set('limit', '8');
  url.searchParams.set('accept-language', lang);

  const res = await fetch(url.toString(), {
    signal,
    headers: { Accept: 'application/json' },
  });
  if (!res.ok) return [];
  const data = (await res.json()) as NominatimResult[];
  if (!Array.isArray(data)) return [];

  return data.map((item) => formatNominatimSuggestion(item, lang));
}

function mergeAndDedupe(primary: PlaceSuggestion[], secondary: PlaceSuggestion[]): PlaceSuggestion[] {
  const merged: PlaceSuggestion[] = [];

  const isDuplicate = (candidate: PlaceSuggestion) =>
    merged.some(
      (existing) =>
        existing.shortName.toLowerCase() === candidate.shortName.toLowerCase() &&
        Math.abs(existing.lat - candidate.lat) < 0.04 &&
        Math.abs(existing.lng - candidate.lng) < 0.04
    );

  for (const item of [...primary, ...secondary]) {
    if (!isDuplicate(item)) {
      merged.push(item);
    }
    if (merged.length >= 12) break;
  }
  return merged;
}

/**
 * Hybrid global autocomplete:
 * - Fast prefix settlement search via Open-Meteo GeoNames (gives Polish gmina/powiat/województwo
 *   and Chinese cities in Polish/English/Pinyin instantly).
 * - Automatic OpenStreetMap Nominatim companion for CJK Hanzi (上海/北京/深圳), street addresses,
 *   multi-part queries ("Grabówka białostocki"), or when more results are needed.
 */
export async function searchPlaces(
  query: string,
  lang: Language,
  signal?: AbortSignal,
  forceFullOsm = false
): Promise<PlaceSuggestion[]> {
  const trimmed = query.trim();
  const isCjk = CJK_REGEX.test(trimmed);
  if (!trimmed || (!isCjk && trimmed.length < 2)) return [];

  const cacheKey = `${lang}:${forceFullOsm ? 'full:' : ''}${trimmed.toLowerCase()}`;
  const cached = searchCache.get(cacheKey);
  if (cached) return cached;

  const looksLikeAddressOrCompound =
    forceFullOsm || isCjk || /[,0-9]/.test(trimmed) || trimmed.includes(' ');

  let primary: PlaceSuggestion[] = [];
  let secondary: PlaceSuggestion[] = [];

  if (isCjk) {
    // Nominatim handles Chinese characters (上海, 北京, 深圳, 广州) directly
    primary = await queryNominatim(trimmed, lang, signal).catch(() => []);
  } else if (looksLikeAddressOrCompound) {
    // Query both in parallel so compound queries ("Grabówka białostocki", "ul. Lipowa 5") always hit
    const [om, nom] = await Promise.all([
      queryOpenMeteo(trimmed, lang, signal).catch(() => []),
      queryNominatim(trimmed, lang, signal).catch(() => []),
    ]);
    primary = nom.length > 0 && /[,0-9]/.test(trimmed) ? nom : om;
    secondary = nom.length > 0 && /[,0-9]/.test(trimmed) ? om : nom;
  } else {
    // Fast settlement autocomplete first
    primary = await queryOpenMeteo(trimmed, lang, signal).catch(() => []);
    // If Open-Meteo has few hits (e.g. niche hamlet or local OSM name), enrich with Nominatim
    if (primary.length < 4 && !signal?.aborted) {
      secondary = await queryNominatim(trimmed, lang, signal).catch(() => []);
    }
  }

  const results = mergeAndDedupe(primary, secondary);

  if (!signal?.aborted) {
    if (searchCache.size > 120) {
      const oldestKey = searchCache.keys().next().value;
      if (oldestKey) searchCache.delete(oldestKey);
    }
    searchCache.set(cacheKey, results);
  }

  return results;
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
    const formatted = formatNominatimSuggestion(data, lang);
    return {
      placeName: formatted.shortName,
      address: formatted.subtitle,
    };
  } catch {
    return null;
  }
}
