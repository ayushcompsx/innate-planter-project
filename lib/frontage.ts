import { askJson, type ImagePart } from './gemini';
import { T } from './thresholds';
import type { Box, FrontageAssessment, Venue } from './types';

const num = (v: unknown, lo: number, hi: number, d = 0) => (typeof v === 'number' && Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : d);
const bool = (v: unknown) => v === true;

function box(v: unknown): Box | null {
  if (!v || typeof v !== 'object') return null;
  const o = v as Record<string, unknown>;
  const b = { x: num(o.x, 0, 1, NaN), y: num(o.y, 0, 1, NaN), w: num(o.w, 0, 1, NaN), h: num(o.h, 0, 1, NaN) };
  return Object.values(b).some(Number.isNaN) || b.w < 0.02 || b.h < 0.05 ? null : b;
}

/** Defensive coercion: model output is untrusted input. Anything malformed becomes a conservative value. */
export function coerceAssessment(raw: unknown): FrontageAssessment {
  const o = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const anchor = o.freeAnchor && typeof o.freeAnchor === 'object' ? (o.freeAnchor as Record<string, unknown>) : null;
  const tones = ['dark', 'light', 'brick', 'stone', 'painted', 'other'] as const;
  return {
    entranceVisible: bool(o.entranceVisible),
    door: box(o.door),
    doorFullyInFrame: bool(o.doorFullyInFrame),
    obliqueAngleDeg: num(o.obliqueAngleDeg, 0, 90, 90),
    occlusion: num(o.occlusion, 0, 1, 1),
    imageQuality: num(o.imageQuality, 0, 10, 0),
    bareness: num(o.bareness, 0, 10, 0),
    existingPlanters: Math.round(num(o.existingPlanters, 0, 20, 0)),
    identifiableFaces: bool(o.identifiableFaces),
    signageContradictsVenue: bool(o.signageContradictsVenue),
    chainSignage: bool(o.chainSignage),
    facadeTone: (tones as readonly string[]).includes(o.facadeTone as string) ? (o.facadeTone as FrontageAssessment['facadeTone']) : 'other',
    freeSide: o.freeSide === 'right' ? 'right' : 'left',
    freeAnchor: anchor && Number.isFinite(anchor.x) && Number.isFinite(anchor.y) ? { x: num(anchor.x, 0, 1), y: num(anchor.y, 0, 1) } : null,
    freePavementWidthM: num(o.freePavementWidthM, 0, 20, 0),
    notes: typeof o.notes === 'string' ? o.notes.slice(0, 300) : '',
  };
}

export function frontagePrompt(v: Venue): string {
  return `You are inspecting a street-level photo that should show the entrance of "${v.name}" (${v.address}), a ${v.primaryType ?? 'street-facing'} venue in London.
Our client sells planters. We need to know if this photo is usable to composite planters beside the entrance, and whether the frontage is bare.
All coordinates are normalised 0-1 of the image (x right, y down). Answer ONLY with JSON:
{
 "entranceVisible": boolean,            // a real customer entrance door of THIS venue (under its own sign) is clearly visible
 "door": {"x":0-1,"y":0-1,"w":0-1,"h":0-1} | null,  // tight box around the CUSTOMER ENTRANCE door leaf of THIS venue (frame to threshold), used as a 2.0 m scale reference. It must sit directly beneath this venue's own fascia/sign/awning. Never use a neighbouring shop's door or a separate residential/flat door beside the shopfront (typically a plain, narrow door next to the shop window). For glazed or folding fronts use one glazed door leaf.
 "doorFullyInFrame": boolean,           // door top and base both visible, not cropped
 "obliqueAngleDeg": number,             // how far the facade is from front-on (0 = perfectly frontal)
 "occlusion": 0-1,                      // fraction of the entrance zone blocked by vehicles, scaffolding, bins, people, trees
 "imageQuality": 0-10,                  // sharpness, exposure, resolution for compositing
 "bareness": 0-10,                      // 10 = no plants/planters/furniture dressing the entrance, 0 = already richly dressed
 "existingPlanters": integer,           // plants or planters already at the entrance
 "identifiableFaces": boolean,          // any un-blurred recognisable face
 "signageContradictsVenue": boolean,    // legible signage shows a DIFFERENT business name than "${v.name}"
 "chainSignage": boolean,               // signage is a national/international chain brand
 "facadeTone": "dark"|"light"|"brick"|"stone"|"painted"|"other",
 "freeSide": "left"|"right",            // which side of the door has more clear pavement for planters
 "freeAnchor": {"x":0-1,"y":0-1} | null,// where the CENTRE OF THE BASE of the first planter would stand on the pavement, beside the door, on the same ground plane as the door threshold
 "freePavementWidthM": number,          // estimated clear width on that side, in metres, using the door (2.0 m tall) for scale: the stretch of facade/frontage beside the door where a planter could stand against the wall or in front of plain glazing, not blocked by furniture, bins, bikes, a pillar or another door
 "notes": string
}
Be strict and literal. If unsure, choose the conservative value (entranceVisible=false, bareness low).`;
}

export async function assessFrontage(img: ImagePart, venue: Venue): Promise<FrontageAssessment> {
  return coerceAssessment(await askJson(frontagePrompt(venue), [img]));
}

/** Pure accept/reject bar for a frame. Returns every failed criterion so rejections are explainable in aggregate. */
export function decideFrontage(a: FrontageAssessment): { accepted: boolean; reasons: string[] } {
  const r: string[] = [];
  if (!a.entranceVisible) r.push('entrance not clearly visible');
  if (!a.door) r.push('no door box (cannot derive scale)');
  else {
    if (a.door.h < T.MIN_DOOR_HEIGHT_FRAC) r.push(`door too small in frame (${(a.door.h * 100).toFixed(0)}% of height)`);
    if (a.door.h > T.MAX_DOOR_HEIGHT_FRAC) r.push('door fills the frame; no room for planters');
    if (a.door.y + a.door.h > 1 - T.DOOR_EDGE_MARGIN) r.push('door base cropped');
  }
  if (!a.doorFullyInFrame) r.push('door cropped');
  if (a.obliqueAngleDeg > T.MAX_OBLIQUE_DEG) r.push(`facade too oblique (${a.obliqueAngleDeg.toFixed(0)}°)`);
  if (a.occlusion > T.MAX_OCCLUSION) r.push(`entrance occluded (${(a.occlusion * 100).toFixed(0)}%)`);
  if (a.imageQuality < T.MIN_IMAGE_QUALITY) r.push(`image quality ${a.imageQuality}/10`);
  if (a.bareness < T.MIN_BARENESS || a.existingPlanters > 1) r.push(`frontage already dressed (bareness ${a.bareness}/10, ${a.existingPlanters} planters)`);
  if (a.identifiableFaces) r.push('identifiable faces visible (privacy)');
  if (a.signageContradictsVenue) r.push('signage shows a different business (wrong building)');
  if (a.chainSignage) r.push('chain signage');
  if (!a.freeAnchor) r.push('no free pavement anchor');
  if (a.freePavementWidthM < T.MIN_FREE_PAVEMENT_M) r.push(`only ${a.freePavementWidthM.toFixed(1)} m clear pavement`);
  return { accepted: r.length === 0, reasons: r };
}


/** Stage 1 of find-then-zoom: where in a WIDE view is this venue's entrance? Output is untrusted, so it is coerced. */
export function locatePrompt(v: Venue): string {
  return `This is a wide street-level photo. Find the shopfront of "${v.name}" (${v.address}), a ${v.primaryType ?? 'street-facing'} venue in London. Use any legible signage or awning text to identify the right building. Neighbouring shops, flats and side doors do NOT count.
Answer ONLY with JSON: {"found": boolean, "x": 0-1, "confidence": 0-1, "notes": string}
x = horizontal position (0 = left edge, 1 = right edge) of the centre of THIS venue's customer entrance door. found=false if you cannot positively identify the venue's own frontage in this photo (do not guess).`;
}

export interface Located { found: boolean; x: number; confidence: number }
export function coerceLocation(raw: unknown): Located {
  const o = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const x = typeof o.x === 'number' && Number.isFinite(o.x) ? Math.min(1, Math.max(0, o.x)) : 0.5;
  const confidence = typeof o.confidence === 'number' && Number.isFinite(o.confidence) ? Math.min(1, Math.max(0, o.confidence)) : 0;
  return { found: o.found === true && confidence >= 0.4, x, confidence };
}

export async function locateEntrance(img: ImagePart, venue: Venue): Promise<Located> {
  return coerceLocation(await askJson(locatePrompt(venue), [img]));
}
