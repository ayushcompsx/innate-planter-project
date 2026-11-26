import sharp from 'sharp';
import { T } from './thresholds';
import { log, warn } from './log';
import { getPanoMeta, planAttempts, fetchImage } from './streetview';
import { fallbackImages } from './fallback';
import { assessFrontage, decideFrontage } from './frontage';
import { chooseProduct, deterministicAllowed, loadCatalog } from './products';
import { decideComposite, deterministicComposite, generativeComposite, judgeComposite, measureChange, pasteBack, planPlacement } from './composite';
import type { CapturedFrame, CompositeAttempt, CompositeResult, FrameAttempt, FrameSource, FrontageAssessment, Venue } from './types';

const toDataUrl = (b: Buffer) => `data:image/jpeg;base64,${b.toString('base64')}`;
export const fromDataUrl = (u: string): Buffer => Buffer.from(u.slice(u.indexOf(',') + 1), 'base64');

/** Normalise any source image to the working scene: upright, sRGB JPEG, fixed width (Lanczos upscale for 640px Street View). */
async function toScene(buf: Buffer): Promise<{ buf: Buffer; width: number; height: number }> {
  const out = await sharp(buf).rotate().resize({ width: T.SCENE_WIDTH_PX, withoutEnlargement: false, kernel: 'lanczos3' }).jpeg({ quality: 92 }).toBuffer({ resolveWithObject: true });
  return { buf: out.data, width: out.info.width, height: out.info.height };
}

export interface CaptureOutcome { frame: CapturedFrame | null; attempts: FrameAttempt[] }

/**
 * Capture ladder: Street View (<=2 framings) -> Google Business photos -> venue website images.
 * Every rung goes through the SAME automated accept/reject bar. No human picks a frame.
 */
export async function captureFrontage(venue: Venue): Promise<CaptureOutcome> {
  const attempts: FrameAttempt[] = [];
  const tryImage = async (source: FrameSource, label: string, load: () => Promise<Buffer>, attribution: string, imageryDate?: string): Promise<CapturedFrame | null> => {
    try {
      const scene = await toScene(await load());
      const assessment = await assessFrontage({ mime: 'image/jpeg', data: scene.buf }, venue);
      const verdict = decideFrontage(assessment);
      attempts.push({ source, label, accepted: verdict.accepted, reasons: verdict.reasons });
      log('frame_attempt', { venue: venue.name, source, label, accepted: verdict.accepted, reasons: verdict.reasons });
      return verdict.accepted ? { source, imageDataUrl: toDataUrl(scene.buf), width: scene.width, height: scene.height, assessment, attribution, imageryDate } : null;
    } catch (e) {
      attempts.push({ source, label, accepted: false, reasons: [`error: ${String(e).slice(0, 120)}`] });
      warn('frame_error', { venue: venue.name, source, label, err: String(e) });
      return null;
    }
  };

  const pano = await getPanoMeta(venue);
  if (!pano.meta) attempts.push({ source: 'streetview', label: 'metadata', accepted: false, reasons: [pano.reason ?? 'no coverage'] });
  else {
    for (const a of planAttempts(pano.meta, venue)) {
      const f = await tryImage('streetview', a.label, () => fetchImage(a.url), '© Google Street View', pano.meta!.date ?? undefined);
      if (f) return { frame: f, attempts };
    }
  }
  for (const fb of await fallbackImages(venue)) {
    const f = await tryImage(fb.source, fb.label, fb.load, fb.source === 'places_photo' ? 'Google Business Profile photo (contributor)' : 'Venue website');
    if (f) return { frame: f, attempts };
  }
  return { frame: null, attempts };
}

export interface CompositeOutcome { result: CompositeResult | null; attempts: CompositeAttempt[]; rejectReason?: string }

/**
 * Composite ladder: generative harmonisation (<=2 tries, 2nd with the 1st's failure reasons fed back)
 * -> deterministic cutout composite (only for products that pass the alpha-quality gate) -> reject the venue.
 */
export async function compositeVenue(venue: Venue, frame: { imageDataUrl: string; assessment: FrontageAssessment }): Promise<CompositeOutcome> {
  const attempts: CompositeAttempt[] = [];
  const scene = fromDataUrl(frame.imageDataUrl);
  const meta = await sharp(scene).metadata();
  const product = chooseProduct(frame.assessment, loadCatalog());
  if (!product) return { result: null, attempts, rejectReason: 'no catalogue product fits the free pavement width' };
  const placed = planPlacement(frame.assessment, product, meta.width!, meta.height!);
  if (!placed.plan) return { result: null, attempts, rejectReason: placed.error };
  const plan = placed.plan;
  const door = { x: frame.assessment.door!.x * meta.width!, y: frame.assessment.door!.y * meta.height!, w: frame.assessment.door!.w * meta.width!, h: frame.assessment.door!.h * meta.height! };

  let reasons: string[] = [];
  for (let i = 0; i < T.MAX_GENERATIVE_ATTEMPTS; i++) {
    try {
      const gen = await generativeComposite(scene, product, plan, reasons);
      const m = await measureChange(scene, gen, plan, door);
      const final = await pasteBack(scene, gen, plan);
      const scores = await judgeComposite(scene, final, product);
      const verdict = decideComposite(scores, m);
      attempts.push({ method: 'generative', accepted: verdict.accepted, reasons: verdict.reasons });
      log('composite_attempt', { venue: venue.name, method: 'generative', try: i + 1, accepted: verdict.accepted, reasons: verdict.reasons });
      if (verdict.accepted) return { result: { productId: product.id, method: 'generative', imageDataUrl: toDataUrl(final), scores, pxPerMetre: plan.pxPerMetre, attempts }, attempts };
      reasons = verdict.reasons;
    } catch (e) {
      attempts.push({ method: 'generative', accepted: false, reasons: [`error: ${String(e).slice(0, 120)}`] });
      warn('composite_error', { venue: venue.name, err: String(e) });
    }
  }

  if (await deterministicAllowed(product)) {
    try {
      const final = await deterministicComposite(scene, product, plan);
      const scores = await judgeComposite(scene, final, product);
      const verdict = decideComposite(scores, null);
      attempts.push({ method: 'deterministic', accepted: verdict.accepted, reasons: verdict.reasons });
      if (verdict.accepted) return { result: { productId: product.id, method: 'deterministic', imageDataUrl: toDataUrl(final), scores, pxPerMetre: plan.pxPerMetre, attempts }, attempts };
    } catch (e) {
      attempts.push({ method: 'deterministic', accepted: false, reasons: [`error: ${String(e).slice(0, 120)}`] });
    }
  } else attempts.push({ method: 'deterministic', accepted: false, reasons: [`${product.id}: cutout failed alpha-quality gate, deterministic path disabled`] });

  return { result: null, attempts, rejectReason: 'all composites failed the quality gate' };
}
