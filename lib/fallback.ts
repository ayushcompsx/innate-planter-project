import sharp from 'sharp';
import { cfg } from './config';
import { fetchImage } from './streetview';
import { assertPublicUrl } from './urlSafety';
import { T } from './thresholds';
import type { Venue } from './types';

export interface FallbackImage { label: string; source: 'places_photo' | 'website'; load: () => Promise<Buffer> }

const MIN_WIDTH_PX = 700;
const HINT = /front|exterior|outside|shop|store|entrance|facade|frontage|street|door/i;

async function checkedImage(buf: Buffer): Promise<Buffer> {
  const m = await sharp(buf).metadata();
  if ((m.width ?? 0) < MIN_WIDTH_PX) throw new Error(`too small (${m.width}px)`);
  return buf;
}

function placesPhotos(venue: Venue): FallbackImage[] {
  return venue.photoNames.slice(0, T.MAX_FALLBACK_IMAGES).map((name, i) => ({
    label: `Google Business photo #${i + 1}`,
    source: 'places_photo' as const,
    load: async () => checkedImage(await fetchImage(`https://places.googleapis.com/v1/${name}/media?maxWidthPx=1600&key=${cfg.mapsKey()}`)),
  }));
}

/** Extract og:image / twitter:image / frontage-looking <img> URLs from a venue homepage (size- and time-capped). */
export async function websiteImageUrls(html: string, base: URL): Promise<string[]> {
  const out: string[] = [];
  for (const m of html.matchAll(/<meta[^>]+(?:property|name)=["'](?:og:image|twitter:image)["'][^>]*content=["']([^"']+)["']/gi)) out.push(m[1]);
  for (const m of html.matchAll(/<img[^>]+src=["']([^"']+)["'][^>]*>/gi)) if (HINT.test(m[0])) out.push(m[1]);
  const urls: string[] = [];
  for (const raw of out) {
    try { urls.push(new URL(raw, base).toString()); } catch { /* ignore malformed */ }
  }
  return [...new Set(urls)];
}

export async function websiteImages(venue: Venue): Promise<FallbackImage[]> {
  if (!venue.websiteUri) return [];
  try {
    const base = await assertPublicUrl(venue.websiteUri);
    const res = await fetch(base, { signal: AbortSignal.timeout(6000), headers: { 'User-Agent': 'InnatePrototype/0.1 (+prospecting research)' } });
    if (!res.ok || !(res.headers.get('content-type') ?? '').includes('text/html')) return [];
    const html = (await res.text()).slice(0, 1_500_000);
    const urls = (await websiteImageUrls(html, base)).slice(0, T.MAX_FALLBACK_IMAGES);
    return urls.map((u, i) => ({
      label: `Website image #${i + 1} (${new URL(u).hostname})`,
      source: 'website' as const,
      load: async () => { await assertPublicUrl(u); return checkedImage(await fetchImage(u)); },
    }));
  } catch {
    return [];
  }
}

export async function fallbackImages(venue: Venue): Promise<FallbackImage[]> {
  return [...placesPhotos(venue), ...(await websiteImages(venue))];
}
