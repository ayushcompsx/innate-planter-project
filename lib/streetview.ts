import { cfg } from './config';
import { T } from './thresholds';
import { bearingDeg, bearingGap, destinationPoint, fovForDistance, haversineM, headingOffsetDeg, normHeading } from './geo';
import type { Venue } from './types';

export interface PanoMeta { panoId: string; lat: number; lng: number; date: string | null }
export interface SvAttempt { label: string; url: string; heading: number; fov: number; pitch: number }

/** Free metadata call at an arbitrary point: tells us whether coverage exists, where the camera was, and how old the imagery is. */
async function probePano(at: { lat: number; lng: number }, venue: Venue): Promise<{ meta?: PanoMeta; reason?: string }> {
  const u = new URL('https://maps.googleapis.com/maps/api/streetview/metadata');
  u.searchParams.set('location', `${at.lat},${at.lng}`);
  u.searchParams.set('radius', String(Math.max(1, Math.round(T.MAX_PANO_DISTANCE_M / 2)))); // Google requires an integer
  u.searchParams.set('source', 'outdoor');
  u.searchParams.set('key', cfg.mapsKey());
  const res = await fetch(u, { signal: AbortSignal.timeout(10000) });
  if (!res.ok) return { reason: `metadata HTTP ${res.status}` };
  const j = (await res.json()) as { status: string; pano_id?: string; location?: { lat: number; lng: number }; date?: string };
  if (j.status !== 'OK' || !j.pano_id || !j.location) return { reason: `no outdoor coverage (${j.status})` };
  const dist = haversineM(j.location, venue);
  if (dist > T.MAX_PANO_DISTANCE_M) return { reason: `nearest pano ${Math.round(dist)} m away` };
  if (j.date) {
    const [y, m] = j.date.split('-').map(Number);
    const ageYears = (Date.now() - new Date(y, (m || 1) - 1).getTime()) / (365.25 * 864e5);
    if (ageYears > T.MAX_IMAGERY_AGE_YEARS) return { reason: `imagery ${j.date} is ${ageYears.toFixed(1)} years old` };
  }
  return { meta: { panoId: j.pano_id, lat: j.location.lat, lng: j.location.lng, date: j.date ?? null } };
}

/** Nearest panorama to the venue (kept for simple callers and tests). */
export const getPanoMeta = (venue: Venue) => probePano(venue, venue);

/**
 * Pure selection: from candidate panoramas keep up to MAX_PANOS that look at the venue from clearly different
 * bearings (a pano hugging a side wall and one across the street are different vantage points). Nearest first.
 */
export function pickVantagePanos(cands: PanoMeta[], venue: Venue): PanoMeta[] {
  const uniq = [...new Map(cands.map((c) => [c.panoId, c])).values()].sort((a, b) => haversineM(a, venue) - haversineM(b, venue));
  const picked: PanoMeta[] = [];
  for (const c of uniq) {
    const brg = bearingDeg(venue, c);
    if (picked.every((p) => bearingGap(bearingDeg(venue, p), brg) >= T.MIN_PANO_BEARING_SEPARATION_DEG)) picked.push(c);
    if (picked.length >= T.MAX_PANOS) break;
  }
  return picked;
}

/**
 * Street View's metadata call only returns the single nearest pano, which can be standing against a side wall
 * (it was, for BOBO & WILD: a close-up of stone). So we probe the venue and 4 points around it and keep distinct vantages.
 */
export async function getPanoCandidates(venue: Venue): Promise<{ metas: PanoMeta[]; reason?: string }> {
  const points = [venue, ...[0, 90, 180, 270].map((b) => destinationPoint(venue, b, T.PANO_PROBE_OFFSET_M))];
  const results: { meta?: PanoMeta; reason?: string }[] = await Promise.all(points.map((p) => probePano(p, venue).catch((e) => ({ reason: String(e) }))));
  const metas = pickVantagePanos(results.flatMap((r) => (r.meta ? [r.meta] : [])), venue);
  return metas.length ? { metas } : { metas: [], reason: results.find((r) => r.reason)?.reason ?? 'no coverage' };
}

/**
 * Derive camera framing. Heading = bearing camera -> venue (Places gives the venue's rooftop/entrance point, so
 * this points the optical axis at the door). FOV is sized so ~7 m of frontage fills the frame at that distance.
 * Attempt 2 jitters the heading, because venue points sit slightly off the door in practice.
 */
export function planAttempts(meta: PanoMeta, venue: Venue, jitter = true): SvAttempt[] {
  const base = bearingDeg(meta, venue);
  const fov = fovForDistance(haversineM(meta, venue));
  const offsets = jitter ? [0, T.SV_HEADING_JITTER_DEG] : [0];
  return offsets.map((o) => {
    const heading = normHeading(base + o);
    const pitch = 5;
    const u = new URL('https://maps.googleapis.com/maps/api/streetview');
    u.searchParams.set('size', `${T.SV_SIZE}x${T.SV_SIZE}`);
    u.searchParams.set('pano', meta.panoId);
    u.searchParams.set('heading', heading.toFixed(1));
    u.searchParams.set('fov', String(fov));
    u.searchParams.set('pitch', String(pitch));
    u.searchParams.set('key', cfg.mapsKey());
    return { label: `pano ${meta.panoId.slice(0, 6)} ${Math.round(haversineM(meta, venue))} m, heading ${heading.toFixed(0)}° fov ${fov}° (offset ${o}°)`, url: u.toString(), heading, fov, pitch };
  });
}

export async function fetchImage(url: string, maxBytes = 8_000_000): Promise<Buffer> {
  const res = await fetch(url, { signal: AbortSignal.timeout(15000) });
  if (!res.ok) throw new Error(`image HTTP ${res.status}`);
  const type = res.headers.get('content-type') ?? '';
  if (!type.startsWith('image/')) throw new Error(`not an image (${type})`);
  const buf = Buffer.from(await res.arrayBuffer());
  if (buf.length > maxBytes) throw new Error('image too large');
  return buf;
}

/** All Street View frames to try for a venue, nearest vantage first (it also gets a heading-jitter retry), capped. */
export const planAllAttempts = (metas: PanoMeta[], venue: Venue): SvAttempt[] =>
  metas.flatMap((m, i) => planAttempts(m, venue, i === 0)).slice(0, T.MAX_STREETVIEW_ATTEMPTS);

const viewUrl = (meta: PanoMeta, heading: number, fov: number, pitch = 5) => {
  const u = new URL('https://maps.googleapis.com/maps/api/streetview');
  u.searchParams.set('size', `${T.SV_SIZE}x${T.SV_SIZE}`);
  u.searchParams.set('pano', meta.panoId);
  u.searchParams.set('heading', normHeading(heading).toFixed(1));
  u.searchParams.set('fov', String(fov));
  u.searchParams.set('pitch', String(pitch));
  u.searchParams.set('key', cfg.mapsKey());
  return u.toString();
};

/** Stage 1: a wide view centred on the venue's map pin (the pin is only approximate, so we do not trust it for the final shot). */
export function wideView(meta: PanoMeta, venue: Venue): { heading: number; fov: number; url: string; label: string } {
  const heading = bearingDeg(meta, venue), fov = T.WIDE_FOV;
  return { heading, fov, url: viewUrl(meta, heading, fov), label: `pano ${meta.panoId.slice(0, 6)} ${Math.round(haversineM(meta, venue))} m, wide ${fov}°` };
}

/** Stage 2: tighter shots aimed at the entrance column Gemini found in the wide view. */
export function zoomViews(meta: PanoMeta, wide: { heading: number; fov: number }, x: number): SvAttempt[] {
  const heading = normHeading(wide.heading + headingOffsetDeg(x, wide.fov));
  return T.ZOOM_FOVS.map((fov) => ({ label: `pano ${meta.panoId.slice(0, 6)} zoom ${fov}° at heading ${heading.toFixed(0)}°`, url: viewUrl(meta, heading, fov), heading, fov, pitch: 5 }));
}
