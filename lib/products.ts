import fs from 'node:fs';
import path from 'node:path';
import sharp from 'sharp';
import { T } from './thresholds';
import type { FrontageAssessment } from './types';

export interface Product {
  id: string; name: string; reference: string; cutout: string;
  widthM: number; heightM: number; potHeightM: number; tone: string; bestFor: string[]; minFreeWidthM: number;
  /** [x0,y0,x1,y1] fractions of the reference photo that contain only the product. */
  referenceCrop?: [number, number, number, number];
}

const root = () => process.cwd();
export const referencePath = (p: Product) => path.join(root(), 'assets/products/reference', p.reference);
export const cutoutPath = (p: Product) => path.join(root(), 'assets/products/cutouts', p.cutout);

/** The product reference as shown to the image model and the judge: cropped to the planters only. */
export async function referenceImage(p: Product): Promise<Buffer> {
  const file = fs.readFileSync(referencePath(p));
  if (!p.referenceCrop) return file;
  const m = await sharp(file).metadata();
  const [x0, y0, x1, y1] = p.referenceCrop;
  const left = Math.round(x0 * m.width!), top = Math.round(y0 * m.height!);
  return sharp(file).extract({ left, top, width: Math.max(1, Math.round(x1 * m.width!) - left), height: Math.max(1, Math.round(y1 * m.height!) - top) }).jpeg({ quality: 92 }).toBuffer();
}

export function loadCatalog(): Product[] {
  const raw = JSON.parse(fs.readFileSync(path.join(root(), 'data/products.json'), 'utf8')) as { products: Product[] };
  return raw.products;
}

const TONE_TAG: Record<FrontageAssessment['facadeTone'], string> = {
  dark: 'dark_facade', light: 'light_facade', brick: 'brick', stone: 'stone', painted: 'painted_facade', other: 'glazed_shopfront',
};

/** Rule-based product pick: must physically fit the free pavement, then prefer the product whose tone suits the facade. */
export function chooseProduct(a: FrontageAssessment, catalog: Product[]): Product | null {
  const fits = catalog.filter((p) => p.minFreeWidthM <= a.freePavementWidthM + T.FREE_WIDTH_TOLERANCE_M);
  if (fits.length === 0) return null;
  const tag = TONE_TAG[a.facadeTone];
  return fits.find((p) => p.bestFor.includes(tag)) ?? fits[0];
}

/** Share of semi-transparent pixels in a cutout; high values mean matting failed (translucent subject). */
export async function alphaSemiRatio(file: string): Promise<number> {
  const { data } = await sharp(file).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  let solid = 0, semi = 0;
  for (let i = 3; i < data.length; i += 4) {
    if (data[i] > 245) solid++; else if (data[i] > 10) semi++;
  }
  return solid + semi === 0 ? 1 : semi / (solid + semi);
}

/** The deterministic (cutout) path is only allowed for products whose automatic cutout passes the alpha-quality gate. */
export async function deterministicAllowed(p: Product): Promise<boolean> {
  try { return (await alphaSemiRatio(cutoutPath(p))) <= T.MAX_ALPHA_SEMI_RATIO; } catch { return false; }
}
