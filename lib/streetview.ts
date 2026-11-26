import { cfg } from './config';
import { T } from './thresholds';
import { bearingDeg, fovForDistance, haversineM, normHeading } from './geo';
import type { Venue } from './types';

export interface PanoMeta { panoId: string; lat: number; lng: number; date: string | null }
export interface SvAttempt { label: string; url: string; heading: number; fov: number; pitch: number }

/** Free metadata call: tells us whether coverage exists, where the camera was, and how old the imagery is. */
export async function getPanoMeta(venue: Venue): Promise<{ meta?: PanoMeta; reason?: string }> {
  const u = new URL('https://maps.googleapis.com/maps/api/streetview/metadata');
  u.searchParams.set('location', `${venue.lat},${venue.lng}`);
  u.searchParams.set('radius', String(T.MAX_PANO_DISTANCE_M));
  u.searchParams.set('source', 'outdoor');
  u.searchParams.set('key', cfg.mapsKey());
  const res = await fetch(u);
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

/**
 * Derive camera framing. Heading = bearing camera -> venue (Places gives the venue's rooftop/entrance point, so
 * this points the optical axis at the door). FOV is sized so ~7 m of frontage fills the frame at that distance.
 * Attempt 2 jitters the heading, because venue points sit slightly off the door in practice.
 */
export function planAttempts(meta: PanoMeta, venue: Venue): SvAttempt[] {
  const base = bearingDeg(meta, venue);
  const fov = fovForDistance(haversineM(meta, venue));
  const offsets = [0, T.SV_HEADING_JITTER_DEG, -T.SV_HEADING_JITTER_DEG].slice(0, T.MAX_STREETVIEW_ATTEMPTS);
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
    return { label: `heading ${heading.toFixed(0)}° fov ${fov}° (offset ${o}°)`, url: u.toString(), heading, fov, pitch };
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
