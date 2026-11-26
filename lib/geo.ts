import { T } from './thresholds';

const R = 6371000;
const rad = (d: number) => (d * Math.PI) / 180;
const deg = (r: number) => (r * 180) / Math.PI;

export function haversineM(a: { lat: number; lng: number }, b: { lat: number; lng: number }): number {
  const dLat = rad(b.lat - a.lat);
  const dLng = rad(b.lng - a.lng);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}

/** Initial compass bearing (0-360, clockwise from north) from a to b. */
export function bearingDeg(a: { lat: number; lng: number }, b: { lat: number; lng: number }): number {
  const y = Math.sin(rad(b.lng - a.lng)) * Math.cos(rad(b.lat));
  const x = Math.cos(rad(a.lat)) * Math.sin(rad(b.lat)) - Math.sin(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.cos(rad(b.lng - a.lng));
  return (deg(Math.atan2(y, x)) + 360) % 360;
}

/** Horizontal FOV that makes a frontage of TARGET width fill the frame at the given camera distance. */
export function fovForDistance(distanceM: number): number {
  const d = Math.max(distanceM, 3);
  const fov = 2 * deg(Math.atan(T.TARGET_FRONTAGE_WIDTH_M / 2 / d));
  return Math.round(Math.min(T.MAX_FOV, Math.max(T.MIN_FOV, fov)));
}

export const normHeading = (h: number) => ((h % 360) + 360) % 360;

/** Point `distM` metres from `a` along compass bearing `brgDeg`. */
export function destinationPoint(a: { lat: number; lng: number }, brgDeg: number, distM: number): { lat: number; lng: number } {
  const d = distM / R, b = rad(brgDeg), lat1 = rad(a.lat), lng1 = rad(a.lng);
  const lat2 = Math.asin(Math.sin(lat1) * Math.cos(d) + Math.cos(lat1) * Math.sin(d) * Math.cos(b));
  const lng2 = lng1 + Math.atan2(Math.sin(b) * Math.sin(d) * Math.cos(lat1), Math.cos(d) - Math.sin(lat1) * Math.sin(lat2));
  return { lat: deg(lat2), lng: ((deg(lng2) + 540) % 360) - 180 };
}

/** Smallest absolute difference between two compass bearings (0-180). */
export const bearingGap = (a: number, b: number) => { const d = Math.abs(normHeading(a) - normHeading(b)); return d > 180 ? 360 - d : d; };

/** Horizontal angle (deg, +right) of image column x (0-1) relative to the optical axis, for a pinhole camera with horizontal FOV `fovDeg`. */
export const headingOffsetDeg = (x: number, fovDeg: number) => deg(Math.atan((2 * Math.min(1, Math.max(0, x)) - 1) * Math.tan(rad(fovDeg) / 2)));
