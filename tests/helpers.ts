import sharp from 'sharp';
import type { FrontageAssessment } from '../lib/types';

export const W = 1024, H = 768;

/** Synthetic shopfront: textured wall, dark door, paving. Enough structure for diff/scale tests without network. */
export async function syntheticScene(): Promise<Buffer> {
  const svg = `<svg width="${W}" height="${H}" xmlns="http://www.w3.org/2000/svg">
    <defs><linearGradient id="w" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#b9a58f"/><stop offset="1" stop-color="#9c8a76"/></linearGradient></defs>
    <rect width="${W}" height="${H}" fill="url(#w)"/>
    <rect y="${H * 0.78}" width="${W}" height="${H * 0.22}" fill="#8d8d8d"/>
    <rect x="300" y="${H * 0.78 - 360}" width="180" height="360" fill="#222"/>
    <rect x="60" y="150" width="180" height="200" fill="#3a4a5a"/></svg>`;
  return sharp(Buffer.from(svg)).jpeg({ quality: 92 }).toBuffer();
}

export const doorBox = { x: 300 / W, y: (H * 0.78 - 360) / H, w: 180 / W, h: 360 / H };

export function assessment(over: Partial<FrontageAssessment> = {}): FrontageAssessment {
  return {
    entranceVisible: true, door: doorBox, doorFullyInFrame: true, obliqueAngleDeg: 10, occlusion: 0.05, imageQuality: 8, bareness: 9,
    existingPlanters: 0, identifiableFaces: false, signageContradictsVenue: false, chainSignage: false, facadeTone: 'light',
    freeSide: 'right', freeAnchor: { x: 0.62, y: 0.79 }, freePavementWidthM: 2.2, notes: '', ...over,
  };
}
