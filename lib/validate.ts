import { LONDON_AREAS } from './places';
import type { FrontageAssessment, Venue } from './types';
import { coerceAssessment } from './frontage';

export class BadRequest extends Error {}

const isStr = (v: unknown, max = 500): v is string => typeof v === 'string' && v.length > 0 && v.length <= max;
const isNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);

export function parseDiscoverBody(b: unknown): { areas: string[] } {
  const o = (b ?? {}) as Record<string, unknown>;
  const areas = Array.isArray(o.areas) ? o.areas.filter((a): a is string => typeof a === 'string' && a in LONDON_AREAS) : [];
  if (areas.length === 0) throw new BadRequest(`areas must include at least one of: ${Object.keys(LONDON_AREAS).join(', ')}`);
  return { areas: areas.slice(0, 4) };
}

export function parseVenue(v: unknown): Venue {
  const o = (v ?? {}) as Record<string, unknown>;
  if (!isStr(o.id, 200) || !isStr(o.name) || !isStr(o.address) || !isNum(o.lat) || !isNum(o.lng)) throw new BadRequest('invalid venue');
  if (o.lat < 51 || o.lat > 52 || o.lng < -1 || o.lng > 1) throw new BadRequest('venue is outside Greater London');
  const strs = (x: unknown) => (Array.isArray(x) ? x.filter((s): s is string => typeof s === 'string' && /^[\w./-]+$/.test(s)).slice(0, 4) : []);
  return {
    id: o.id, name: o.name, address: o.address, postcode: typeof o.postcode === 'string' ? o.postcode : null, lat: o.lat, lng: o.lng,
    types: strs(o.types), primaryType: typeof o.primaryType === 'string' ? o.primaryType : null,
    rating: isNum(o.rating) ? o.rating : null, ratingCount: isNum(o.ratingCount) ? o.ratingCount : 0,
    websiteUri: typeof o.websiteUri === 'string' ? o.websiteUri : null,
    photoNames: strs(o.photoNames).filter((n) => n.startsWith('places/')), area: typeof o.area === 'string' ? o.area : '',
  };
}

export function parseCompositeBody(b: unknown): { venue: Venue; imageDataUrl: string; assessment: FrontageAssessment } {
  const o = (b ?? {}) as Record<string, unknown>;
  if (!isStr(o.imageDataUrl, 6_000_000) || !o.imageDataUrl.startsWith('data:image/jpeg;base64,')) throw new BadRequest('imageDataUrl must be a JPEG data URL');
  return { venue: parseVenue(o.venue), imageDataUrl: o.imageDataUrl, assessment: coerceAssessment(o.assessment) };
}
