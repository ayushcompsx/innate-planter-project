export interface Venue {
  id: string;
  name: string;
  address: string;
  postcode: string | null;
  lat: number;
  lng: number;
  types: string[];
  primaryType: string | null;
  rating: number | null;
  ratingCount: number;
  websiteUri: string | null;
  photoNames: string[];
  area: string;
}

export interface ShortlistDecision {
  venue: Venue;
  score: number;
  accepted: boolean;
  reasons: string[];
}

export type FrameSource = 'streetview' | 'places_photo' | 'website';

export interface Box { x: number; y: number; w: number; h: number } // normalised 0-1

export interface FrontageAssessment {
  entranceVisible: boolean;
  door: Box | null;
  doorFullyInFrame: boolean;
  obliqueAngleDeg: number;
  occlusion: number;
  imageQuality: number;
  bareness: number;
  existingPlanters: number;
  identifiableFaces: boolean;
  signageContradictsVenue: boolean;
  chainSignage: boolean;
  facadeTone: 'dark' | 'light' | 'brick' | 'stone' | 'painted' | 'other';
  freeSide: 'left' | 'right';
  freeAnchor: { x: number; y: number } | null; // normalised base-centre of first planter on the pavement
  freePavementWidthM: number;
  notes: string;
}

export interface FrameAttempt {
  source: FrameSource;
  label: string;
  accepted: boolean;
  reasons: string[];
}

export interface CapturedFrame {
  source: FrameSource;
  imageDataUrl: string;
  width: number;
  height: number;
  assessment: FrontageAssessment;
  attribution: string;
  imageryDate?: string;
}

export interface CompositeScores {
  fidelity: number; scale: number; perspective: number; grounding: number; lighting: number;
  blocksEntrance: boolean; artefacts: string[]; minor?: string[]; summary: string;
}

export interface CompositeAttempt {
  method: 'generative' | 'deterministic';
  accepted: boolean;
  reasons: string[];
}

export interface CompositeResult {
  productId: string;
  method: 'generative' | 'deterministic';
  imageDataUrl: string;
  scores: CompositeScores;
  pxPerMetre: number;
  attempts: CompositeAttempt[];
}

export interface PlacementPlan {
  pxPerMetre: number;
  box: { x: number; y: number; w: number; h: number }; // pixels, y = top, base at y+h
  region: { x: number; y: number; w: number; h: number }; // editable region (pixels)
}
