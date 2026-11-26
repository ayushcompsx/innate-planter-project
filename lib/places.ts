import { cfg } from './config';
import { T } from './thresholds';
import { log, warn } from './log';
import type { ShortlistDecision, Venue } from './types';

/** Venue categories the client sells into (cafes, restaurants, salons). */
const TARGET_QUERIES: { query: string; type: string }[] = [
  { query: 'independent cafe', type: 'cafe' },
  { query: 'independent restaurant', type: 'restaurant' },
  { query: 'hair salon', type: 'hair_salon' },
];

/** Neighbourhoods with dense high-street frontages. Extend freely: discovery is stateless. */
export const LONDON_AREAS: Record<string, { lat: number; lng: number }> = {
  Peckham: { lat: 51.4739, lng: -0.0694 },
  Hackney: { lat: 51.5449, lng: -0.0553 },
  Brixton: { lat: 51.4613, lng: -0.1156 },
  'Kentish Town': { lat: 51.5502, lng: -0.1402 },
  Walthamstow: { lat: 51.5832, lng: -0.0197 },
  Deptford: { lat: 51.4786, lng: -0.0262 },
  Clapham: { lat: 51.4620, lng: -0.1384 },
  Islington: { lat: 51.5362, lng: -0.1033 },
};

const CHAIN_NAMES = new Set([
  'starbucks', 'costa coffee', 'costa', 'pret a manger', 'pret', 'caffe nero', 'greggs', 'nandos', "nando's", 'mcdonalds',
  "mcdonald's", 'burger king', 'kfc', 'subway', 'pizza express', 'pizzaexpress', 'wagamama', 'itsu', 'leon', 'tortilla',
  'wasabi', 'gail s', "gail's", 'gails', 'paul', 'patisserie valerie', 'ask italian', 'zizzi', 'prezzo', 'bills', 'byron',
  'five guys', 'honest burgers', 'dishoom', 'yo sushi', 'tonic', 'supercuts', 'toni & guy', 'toni and guy', 'headmasters',
  'franck provost', 'rush hair', 'sassoon', 'tgi fridays', 'wetherspoon', "j d wetherspoon", 'harvester', 'cote', 'franco manca',
]);

const UK_POSTCODE = /\b([A-Z]{1,2}\d[A-Z\d]?\s?\d[A-Z]{2})\b/i;

export function extractPostcode(address: string): string | null {
  const m = UK_POSTCODE.exec(address);
  if (!m) return null;
  const raw = m[1].toUpperCase().replace(/\s+/g, '');
  return `${raw.slice(0, -3)} ${raw.slice(-3)}`;
}

export const normaliseName = (n: string) => n.toLowerCase().replace(/[^a-z0-9& ]/g, '').replace(/\s+/g, ' ').trim();

interface RawPlace {
  id: string;
  displayName?: { text: string };
  formattedAddress?: string;
  location?: { latitude: number; longitude: number };
  types?: string[];
  primaryType?: string;
  rating?: number;
  userRatingCount?: number;
  businessStatus?: string;
  websiteUri?: string;
  photos?: { name: string }[];
}

const FIELD_MASK = [
  'places.id', 'places.displayName', 'places.formattedAddress', 'places.location', 'places.types', 'places.primaryType',
  'places.rating', 'places.userRatingCount', 'places.businessStatus', 'places.websiteUri', 'places.photos',
].join(',');

export function toVenue(p: RawPlace, area: string): Venue | null {
  if (!p.id || !p.displayName?.text || !p.location || p.businessStatus !== 'OPERATIONAL') return null;
  const address = p.formattedAddress ?? '';
  return {
    id: p.id,
    name: p.displayName.text,
    address,
    postcode: extractPostcode(address),
    lat: p.location.latitude,
    lng: p.location.longitude,
    types: p.types ?? [],
    primaryType: p.primaryType ?? null,
    rating: p.rating ?? null,
    ratingCount: p.userRatingCount ?? 0,
    websiteUri: p.websiteUri ?? null,
    photoNames: (p.photos ?? []).slice(0, 4).map((x) => x.name),
    area,
  };
}

async function searchText(query: string, type: string, centre: { lat: number; lng: number }): Promise<RawPlace[]> {
  const res = await fetch('https://places.googleapis.com/v1/places:searchText', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Goog-Api-Key': cfg.mapsKey(), 'X-Goog-FieldMask': FIELD_MASK },
    body: JSON.stringify({
      textQuery: query,
      includedType: type,
      regionCode: 'GB',
      languageCode: 'en',
      maxResultCount: 20,
      locationBias: { circle: { center: { latitude: centre.lat, longitude: centre.lng }, radius: 1500 } },
    }),
  });
  if (!res.ok) throw new Error(`Places searchText ${res.status}: ${(await res.text()).slice(0, 200)}`);
  const json = (await res.json()) as { places?: RawPlace[] };
  return json.places ?? [];
}

/** Pull raw candidates from Google Places for the given neighbourhoods. Failures in one query do not abort the run. */
export async function discoverVenues(areas: string[]): Promise<Venue[]> {
  const byId = new Map<string, Venue>();
  for (const area of areas) {
    const centre = LONDON_AREAS[area];
    if (!centre) continue;
    const results = await Promise.allSettled(TARGET_QUERIES.map((q) => searchText(`${q.query} in ${area} London`, q.type, centre)));
    const failures = results.filter((r): r is PromiseRejectedResult => r.status === 'rejected');
    if (failures.length === results.length) throw failures[0].reason; // total outage / bad key must not look like "no venues"
    results.forEach((r, i) => {
      if (r.status === 'rejected') return warn('places_query_failed', { area, q: TARGET_QUERIES[i].query, err: String(r.reason) });
      for (const p of r.value) {
        const v = toVenue(p, area);
        if (v && !byId.has(v.id)) byId.set(v.id, v);
      }
    });
  }
  log('discover_done', { areas, venues: byId.size });
  return [...byId.values()];
}

/**
 * Stage-1 shortlist: metadata only, zero image cost. Scores 0-100; rejects chains and venues unlikely to be
 * owner-operated street-facing businesses. Pure function so it is unit-testable and cheap to run on 5,000+ venues.
 */
export function shortlist(venues: Venue[]): ShortlistDecision[] {
  const nameCounts = new Map<string, number>();
  for (const v of venues) nameCounts.set(normaliseName(v.name), (nameCounts.get(normaliseName(v.name)) ?? 0) + 1);

  return venues
    .map((venue): ShortlistDecision => {
      const reasons: string[] = [];
      const n = normaliseName(venue.name);
      if (CHAIN_NAMES.has(n) || [...CHAIN_NAMES].some((c) => n.startsWith(c + ' '))) reasons.push('known chain');
      if ((nameCounts.get(n) ?? 0) >= T.CHAIN_NAME_REPEAT) reasons.push('name repeats across the pool (likely multi-site)');
      if (venue.ratingCount > T.MAX_RATING_COUNT) reasons.push(`${venue.ratingCount} reviews: too large/touristy to be a small independent`);
      if (venue.ratingCount < T.MIN_RATING_COUNT) reasons.push('too few reviews to trust it is a live trading business');
      if (venue.types.some((t) => ['lodging', 'shopping_mall', 'supermarket', 'gas_station', 'airport'].includes(t))) reasons.push('not a street-facing hospitality/personal-care unit');
      if (!venue.postcode) reasons.push('no UK postcode in address');
      if (venue.photoNames.length === 0 && !venue.websiteUri) reasons.push('no fallback imagery source (no photos, no website)');

      // Soft score: prefer owner-operated sweet spot (~30-400 reviews), solid rating, a website we can fall back to.
      let score = 50;
      if (venue.ratingCount >= 30 && venue.ratingCount <= 400) score += 20;
      if (venue.rating !== null && venue.rating >= 4.2) score += 10;
      if (venue.websiteUri) score += 10;
      if (venue.photoNames.length >= 2) score += 5;
      if (venue.types.includes('cafe') || venue.types.includes('restaurant') || venue.types.includes('hair_salon')) score += 5;

      return { venue, score, accepted: reasons.length === 0, reasons };
    })
    .sort((a, b) => Number(b.accepted) - Number(a.accepted) || b.score - a.score);
}
