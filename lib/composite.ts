import sharp from 'sharp';
import { T } from './thresholds';
import { cutoutPath, referenceImage, type Product } from './products';
import type { CompositeScores, FrontageAssessment, PlacementPlan } from './types';
import { askJson, editImage } from './gemini';
import fs from 'node:fs';

type Rect = { x: number; y: number; w: number; h: number };
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

/**
 * Scale + placement. Real-world scale comes from the door: door height in pixels / 2.0 m = pixels per metre at the
 * door's depth. Planters stand beside the door on the same ground plane, so the same px/m applies (first-order
 * perspective; the frontal framing in capture keeps depth difference small).
 */
export function planPlacement(a: FrontageAssessment, p: Product, W: number, H: number): { plan?: PlacementPlan; error?: string } {
  if (!a.door || !a.freeAnchor) return { error: 'missing door or anchor' };
  const doorPx = { x: a.door.x * W, y: a.door.y * H, w: a.door.w * W, h: a.door.h * H };
  const pxPerMetre = doorPx.h / T.REFERENCE_DOOR_HEIGHT_M;
  const w = p.widthM * pxPerMetre;
  const h = p.heightM * pxPerMetre;
  const doorBase = doorPx.y + doorPx.h;
  const baseY = clamp(a.freeAnchor.y * H, doorBase - 0.04 * H, doorBase + 0.06 * H);
  let x = a.freeAnchor.x * W - w / 2;
  const clear = T.DOOR_CLEARANCE_M * pxPerMetre;
  if (a.freeSide === 'right') x = Math.max(x, doorPx.x + doorPx.w + clear);
  else x = Math.min(x, doorPx.x - clear - w);
  if (x < 0 || x + w > W) return { error: `planter (${(w / pxPerMetre).toFixed(2)} m wide) would be cropped by the image edge` };
  if (baseY - h < 0) return { error: `planter (${p.heightM} m tall) would exceed the top of the frame` };
  const box: Rect = { x, y: baseY - h, w, h };
  const rx = Math.max(0, x - w * T.MASK_MARGIN_X);
  const ry = Math.max(0, box.y - h * T.MASK_MARGIN_TOP);
  const rr = Math.min(W, x + w * (1 + T.MASK_MARGIN_X));
  const rb = Math.min(H, baseY + h * T.MASK_MARGIN_BOTTOM);
  return { plan: { pxPerMetre, box, region: { x: rx, y: ry, w: rr - rx, h: rb - ry } } };
}

async function meanLuma(buf: Buffer, rect: Rect): Promise<number> {
  const r = { left: Math.round(rect.x), top: Math.round(rect.y), width: Math.max(1, Math.round(rect.w)), height: Math.max(1, Math.round(rect.h)) };
  const s = await sharp(buf).extract(r).greyscale().stats();
  return s.channels[0].mean;
}

/** Tier 2: real client cutout, scaled, brightness-matched, with a contact shadow. No generative model involved. */
export async function deterministicComposite(scene: Buffer, p: Product, plan: PlacementPlan): Promise<Buffer> {
  const { box } = plan;
  const meta = await sharp(scene).metadata();
  const W = meta.width!, H = meta.height!;
  const trimmed = await sharp(cutoutPath(p)).trim({ threshold: 5 }).toBuffer();
  const prod = await sharp(trimmed).resize({ height: Math.round(box.h) }).toBuffer({ resolveWithObject: true });
  const cw = prod.info.width, ch = prod.info.height;
  const cx = box.x + box.w / 2;
  const left = Math.round(cx - cw / 2), top = Math.round(box.y + box.h - ch);
  if (left < 0 || left + cw > W || top < 0) throw new Error('cutout falls outside frame');

  const sceneL = await meanLuma(scene, { x: box.x - box.w * 0.3, y: box.y + box.h * 0.4, w: box.w * 1.6, h: box.h * 0.6 });
  const flat = await sharp(prod.data).flatten({ background: '#808080' }).toBuffer();
  const prodL = await meanLuma(flat, { x: 0, y: 0, w: cw, h: ch });
  const gain = clamp(Math.sqrt(sceneL / Math.max(prodL, 1)), 0.75, 1.2);
  const tinted = await sharp(prod.data).modulate({ brightness: gain }).blur(0.6).toBuffer();

  const sw = Math.round(cw * 1.5), sh = Math.round(cw * 0.34);
  const shadowSvg = `<svg width="${sw}" height="${sh}" xmlns="http://www.w3.org/2000/svg"><defs><filter id="b"><feGaussianBlur stdDeviation="${(cw * 0.05).toFixed(1)}"/></filter></defs><ellipse cx="${sw / 2}" cy="${sh / 2}" rx="${sw * 0.36}" ry="${sh * 0.26}" fill="black" fill-opacity="0.5" filter="url(#b)"/></svg>`;
  const shadowLeft = Math.round(cx - sw / 2);
  const shadowTop = Math.round(box.y + box.h - sh * 0.55);
  return sharp(scene)
    .composite([
      { input: Buffer.from(shadowSvg), left: Math.max(0, shadowLeft), top: clamp(shadowTop, 0, H - sh) },
      { input: tinted, left, top },
    ])
    .jpeg({ quality: 90 }).toBuffer();
}

/** Nearest aspect ratio the image model can output, so the edited photo keeps the scene's framing (no stretch/crop => no false "drift"). */
export function nearestAspect(W: number, H: number): string {
  const opts = ['1:1', '2:3', '3:2', '3:4', '4:3', '4:5', '5:4', '9:16', '16:9', '21:9'];
  const r = W / H;
  return opts.reduce((best, o) => { const [a, b] = o.split(':').map(Number); const [c, d] = best.split(':').map(Number); return Math.abs(Math.log(a / b / r)) < Math.abs(Math.log(c / d / r)) ? o : best; });
}

/**
 * Guided edit. We do NOT ask the model to decide where the planter goes (it often ignored the position, which our
 * paste-back step then discarded => "product missing"). Instead the real cut-out is pasted at the planned size and
 * position first (deterministic, door-scaled), and the model only has to make it photographic.
 */
export function generativePrompt(p: Product, retryReasons: string[]): string {
  return `Image 1 is a photograph of a real shopfront with the client's product "${p.name}" already pasted in as a rough cut-out collage, at the CORRECT position and size. Image 2 is a clean reference photo of that exact product.
TASK: make Image 1 photorealistic. Keep the product exactly where it is: same position, same size, same proportions. Do NOT move, resize, rotate, mirror or redesign it.
IMAGE 2 IS A PRODUCT REFERENCE ONLY: copy ONLY the planter and its plants from it. Ignore everything else in Image 2 (background, building, windows, mannequins, signage, pavement, people, lighting, weather). Never copy any person, window, vehicle or background from Image 2 into Image 1; the door, shop window and lighting of Image 1 must stay as they are.
PRODUCT FIDELITY: it must look like Image 2 (same shape, material, colour, planting). Where the cut-out has torn edges, halos, see-through areas or missing parts (for example stepped modules, flowers, foliage), restore them by copying from Image 2.
REALISM: match the scene's light direction, colour temperature and sharpness; add a soft contact shadow on the pavement and subtle ambient occlusion; it must stand on the ground, not float.
BASE: the product stands flat on the pavement. Do NOT add legs, feet, a stand, a plinth or any support that is not in Image 2; keep the base edge crisp, with a thin natural contact shadow directly under it.
PRESERVE: everything outside the product and its shadow must stay identical to Image 1 (building, door, windows, signage, people, vehicles, sky, pavement). Add no text, people, extra plants or other objects. Output the full photo at the same framing and aspect ratio as Image 1.${retryReasons.length ? `\nA previous attempt was rejected for: ${retryReasons.join('; ')}. Fix these specifically.` : ''}`;
}

export interface CropPlan { left: number; top: number; width: number; height: number; k: number; plan: PlacementPlan }

/** Pure geometry: crop around the planter region (plus padding), and the plan re-expressed in the enlarged crop's pixels. */
export function planCrop(plan: PlacementPlan, W: number, H: number): CropPlan {
  const r = plan.region, pad = T.CROP_PAD_FRAC;
  const left = Math.max(0, Math.floor(r.x - r.w * pad)), top = Math.max(0, Math.floor(r.y - r.h * pad));
  const right = Math.min(W, Math.ceil(r.x + r.w * (1 + pad))), bottom = Math.min(H, Math.ceil(r.y + r.h * (1 + pad)));
  const width = right - left, height = bottom - top;
  const k = clamp(T.CROP_TARGET_PX / Math.max(width, height), 1, T.CROP_MAX_UPSCALE);
  const sc = (v: number, o: number) => (v - o) * k;
  return {
    left, top, width, height, k,
    plan: {
      pxPerMetre: plan.pxPerMetre * k,
      box: { x: sc(plan.box.x, left), y: sc(plan.box.y, top), w: plan.box.w * k, h: plan.box.h * k },
      region: { x: sc(r.x, left), y: sc(r.y, top), w: r.w * k, h: r.h * k },
    },
  };
}

/**
 * Generative edit on an ENLARGED CROP around the planter (the planter is only a few hundred px in the full frame, which
 * caps the model's detail). Collage -> model -> shrink -> drop back into the full scene. Returns a full-size image so every
 * downstream check (measureChange / pasteBack / judge) is unchanged.
 */
export async function generativeComposite(scene: Buffer, p: Product, plan: PlacementPlan, retryReasons: string[]): Promise<Buffer> {
  const { width: W, height: H } = await sharp(scene).metadata();
  const c = planCrop(plan, W!, H!);
  const upW = Math.round(c.width * c.k), upH = Math.round(c.height * c.k);
  const up = await sharp(scene).extract({ left: c.left, top: c.top, width: c.width, height: c.height }).resize(upW, upH, { kernel: 'lanczos3' }).jpeg({ quality: 92 }).toBuffer();
  const collage = await deterministicComposite(up, p, c.plan);
  const ref = await referenceImage(p);
  const genUp = await editImage(generativePrompt(p, retryReasons), [
    { mime: 'image/jpeg', data: collage },
    { mime: 'image/jpeg', data: ref },
  ], nearestAspect(upW, upH));
  const genCrop = await sharp(genUp).resize(c.width, c.height, { fit: 'fill', kernel: 'lanczos3' }).jpeg({ quality: 92 }).toBuffer();
  const merged = await sharp(scene).composite([{ input: genCrop, left: c.left, top: c.top }]).jpeg({ quality: 92 }).toBuffer();
  return addContactShadow(merged, plan);
}

/**
 * Re-apply a soft contact shadow under the planter AFTER the generative step. The image model tends to weaken or drop it
 * (the judge's grounding score failed on it for every venue), and a contact shadow is deterministic geometry: a dark,
 * blurred ellipse hugging the base, mostly on the pavement in front of it. Pure darkening, so it never changes colours.
 */
export async function addContactShadow(img: Buffer, plan: PlacementPlan): Promise<Buffer> {
  const { width: W, height: H } = await sharp(img).metadata();
  const { box } = plan;
  const sw = Math.round(box.w * 1.5), sh = Math.round(Math.max(8, box.w * 0.32));
  const blur = Math.max(1.5, box.w * 0.045);
  const svg = `<svg width="${sw}" height="${sh}" xmlns="http://www.w3.org/2000/svg"><defs><filter id="b" x="-30%" y="-60%" width="160%" height="220%"><feGaussianBlur stdDeviation="${blur.toFixed(1)}"/></filter></defs><ellipse cx="${sw / 2}" cy="${sh * 0.42}" rx="${sw * 0.4}" ry="${sh * 0.2}" fill="black" fill-opacity="0.55" filter="url(#b)"/></svg>`;
  const left = Math.round(box.x + box.w / 2 - sw / 2);
  const top = Math.round(box.y + box.h - sh * 0.45);
  if (left < 0 || top < 0 || left + sw > W! || top + sh > H!) return img;
  return sharp(img).composite([{ input: Buffer.from(svg), left, top, blend: 'over' }]).jpeg({ quality: 92 }).toBuffer();
}

async function rawRGB(buf: Buffer, W: number, H: number): Promise<Buffer> {
  return sharp(buf).resize(W, H, { fit: 'fill' }).removeAlpha().raw().toBuffer();
}

/** Guarantee "building unaltered": take generated pixels only inside the feathered edit region; keep original elsewhere. */
export async function pasteBack(scene: Buffer, gen: Buffer, plan: PlacementPlan): Promise<Buffer> {
  const { width: W, height: H } = await sharp(scene).metadata();
  const a = await rawRGB(scene, W!, H!);
  const b = await rawRGB(gen, W!, H!);
  const out = Buffer.from(a);
  const { x, y, w, h } = plan.region;
  const f = T.MASK_FEATHER_PX;
  for (let py = Math.floor(y); py < Math.min(H!, Math.ceil(y + h)); py++) {
    for (let px = Math.floor(x); px < Math.min(W!, Math.ceil(x + w)); px++) {
      const edge = Math.min(px - x, x + w - px, py - y, y + h - py);
      const m = clamp(edge / f, 0, 1);
      const i = (py * W! + px) * 3;
      for (let c = 0; c < 3; c++) out[i + c] = Math.round(a[i + c] * (1 - m) + b[i + c] * m);
    }
  }
  return sharp(out, { raw: { width: W!, height: H!, channels: 3 } }).jpeg({ quality: 90 }).toBuffer();
}

export interface ChangeMeasure { heightRatio: number; centreOffset: number; drift: number; overlapsDoor: boolean; changedPixels: number }

/** Deterministic checks on what the generator actually changed (independent of any model opinion). */
export async function measureChange(scene: Buffer, gen: Buffer, plan: PlacementPlan, door: Rect): Promise<ChangeMeasure> {
  const { width: W0, height: H0 } = await sharp(scene).metadata();
  const s = 2, W = Math.round(W0! / s), H = Math.round(H0! / s);
  const g = (buf: Buffer) => sharp(buf).resize(W, H, { fit: 'fill' }).greyscale().raw().toBuffer();
  const [A, B] = await Promise.all([g(scene), g(gen)]);
  const R = { x: plan.region.x / s, y: plan.region.y / s, w: plan.region.w / s, h: plan.region.h / s };
  const rows = new Array<number>(H).fill(0), cols = new Array<number>(W).fill(0);
  let outsideSum = 0, outsideN = 0, changed = 0;
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const d = Math.abs(A[y * W + x] - B[y * W + x]);
      const inside = x >= R.x && x < R.x + R.w && y >= R.y && y < R.y + R.h;
      if (inside) { if (d > T.CHANGED_PIXEL_LUMA_DELTA) { rows[y]++; cols[x]++; changed++; } }
      else { outsideSum += d; outsideN++; }
    }
  }
  const pct = (arr: number[], p: number) => {
    const total = arr.reduce((t, v) => t + v, 0); if (total === 0) return 0;
    let acc = 0; for (let i = 0; i < arr.length; i++) { acc += arr[i]; if (acc >= total * p) return i; } return arr.length - 1;
  };
  const top = pct(rows, 0.02) * s, bottom = pct(rows, 0.98) * s, left = pct(cols, 0.02) * s, right = pct(cols, 0.98) * s;
  const bh = Math.max(1, bottom - top);
  const cx = (left + right) / 2;
  const overlapW = Math.max(0, Math.min(right, door.x + door.w) - Math.max(left, door.x));
  const overlapH = Math.max(0, Math.min(bottom, door.y + door.h) - Math.max(top, door.y));
  return {
    heightRatio: changed === 0 ? 0 : bh / plan.box.h,
    centreOffset: Math.abs(cx - (plan.box.x + plan.box.w / 2)) / plan.box.w,
    drift: outsideN ? outsideSum / outsideN : 0,
    overlapsDoor: (overlapW * overlapH) / Math.max(1, (right - left) * bh) > 0.1,
    changedPixels: changed,
  };
}

const sc = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? clamp(v, 0, 10) : 0);

export function coerceScores(raw: unknown): CompositeScores {
  const o = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  return {
    fidelity: sc(o.fidelity), scale: sc(o.scale), perspective: sc(o.perspective), grounding: sc(o.grounding), lighting: sc(o.lighting),
    blocksEntrance: o.blocksEntrance !== false,
    artefacts: Array.isArray(o.artefacts) ? o.artefacts.filter((x): x is string => typeof x === 'string').slice(0, 8) : ['unparseable judge output'],
    minor: Array.isArray(o.minor) ? o.minor.filter((x): x is string => typeof x === 'string').slice(0, 8) : [],
    summary: typeof o.summary === 'string' ? o.summary.slice(0, 300) : '',
  };
}

export async function judgeComposite(scene: Buffer, final: Buffer, p: Product): Promise<CompositeScores> {
  const prompt = `Image 1 is the ORIGINAL shopfront. Image 2 is a COMPOSITE where planters were added. Image 3 is the client's REAL product reference ("${p.name}").
You are a strict quality gate: this image may be emailed to a business owner. Score 0-10 (10 = indistinguishable from a real photo / identical product):
 fidelity: does the added product match Image 3 (shape, material, colour, planting) rather than a generic lookalike?
 scale: is its size plausible relative to the door and people/objects (expected height about ${p.heightM} m)?
 perspective: does it sit correctly in the scene's perspective and on the pavement plane?
 grounding: contact shadow / no floating / no cut-out halo?
 lighting: matches scene light, colour temperature, sharpness?
Image 3 is a product reference: judge ONLY the planter, ignore its background. Also: blocksEntrance (boolean: does it obstruct the door or signage), artefacts (ONLY serious defects that would embarrass us if sent: duplicated or extra objects, warped building, changed signage text, extra people, anything copied from Image 3's background such as people, windows or buildings, garbled text; leave it empty otherwise), minor (small imperfections such as shadow strength, slight edge fringing, slight lighting difference; these are already reflected in your scores, do not repeat them in artefacts), summary.
Reply ONLY JSON: {"fidelity":n,"scale":n,"perspective":n,"grounding":n,"lighting":n,"blocksEntrance":bool,"artefacts":[],"minor":[],"summary":""}`;
  return coerceScores(await askJson(prompt, [
    { mime: 'image/jpeg', data: scene }, { mime: 'image/jpeg', data: final }, { mime: 'image/jpeg', data: await referenceImage(p) },
  ]));
}

export function decideComposite(s: CompositeScores, m: ChangeMeasure | null): { accepted: boolean; reasons: string[] } {
  const r: string[] = [];
  if (s.fidelity < T.MIN_FIDELITY) r.push(`product fidelity ${s.fidelity}/10`);
  if (s.scale < T.MIN_SCALE) r.push(`scale ${s.scale}/10`);
  if (s.perspective < T.MIN_PERSPECTIVE) r.push(`perspective ${s.perspective}/10`);
  if (s.grounding < T.MIN_GROUNDING) r.push(`grounding/shadow ${s.grounding}/10`);
  if (s.lighting < T.MIN_LIGHTING) r.push(`lighting ${s.lighting}/10`);
  if (s.blocksEntrance) r.push('blocks entrance or signage');
  if (s.artefacts.length) r.push(`artefacts: ${s.artefacts.join(', ')}`);
  if (m) {
    if (m.changedPixels === 0) r.push('no visible planter was added');
    else {
      if (m.heightRatio < T.HEIGHT_RATIO_MIN || m.heightRatio > T.HEIGHT_RATIO_MAX) r.push(`measured planter height is ${(m.heightRatio * 100).toFixed(0)}% of the planned scale`);
      if (m.centreOffset > 0.6) r.push('planter not where planned');
      if (m.overlapsDoor) r.push('planter overlaps the door');
    }
    if (m.drift > T.MAX_SCENE_DRIFT) r.push(`generator altered the wider scene (drift ${m.drift.toFixed(1)})`);
  }
  return { accepted: r.length === 0, reasons: r };
}
