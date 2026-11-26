/** Every accept/reject bar in the pipeline lives here, so design.md and code cannot drift apart. */
export const T = {
  // --- reference geometry
  /** UK external door leaf is 1981 mm; shopfront doors are commonly 2.0-2.1 m. We use 2.0 m (+/-5% error). */
  REFERENCE_DOOR_HEIGHT_M: 2.0,
  // --- venue shortlist (stage 1, metadata only)
  MIN_RATING_COUNT: 8,
  MAX_RATING_COUNT: 1500,
  CHAIN_NAME_REPEAT: 2,
  // --- street view capture
  MAX_PANO_DISTANCE_M: 45,
  MAX_IMAGERY_AGE_YEARS: 5,
  SV_SIZE: 640,
  TARGET_FRONTAGE_WIDTH_M: 7,
  MIN_FOV: 45,
  MAX_FOV: 90,
  SV_HEADING_JITTER_DEG: 18,
  MAX_STREETVIEW_ATTEMPTS: 2,
  MAX_FALLBACK_IMAGES: 2,
  // --- frontage judgement (vision model scores are 0-10)
  MIN_IMAGE_QUALITY: 5,
  MIN_BARENESS: 6,
  MAX_OBLIQUE_DEG: 35,
  MAX_OCCLUSION: 0.3,
  MIN_DOOR_HEIGHT_FRAC: 0.25,
  MAX_DOOR_HEIGHT_FRAC: 0.9,
  DOOR_EDGE_MARGIN: 0.02,
  MIN_FREE_PAVEMENT_M: 0.9,
  // --- compositing
  SCENE_WIDTH_PX: 1024,
  DOOR_CLEARANCE_M: 0.15,
  MASK_MARGIN_X: 0.25,
  MASK_MARGIN_TOP: 0.2,
  MASK_MARGIN_BOTTOM: 0.15,
  MASK_FEATHER_PX: 14,
  CHANGED_PIXEL_LUMA_DELTA: 28,
  HEIGHT_RATIO_MIN: 0.7,
  HEIGHT_RATIO_MAX: 1.4,
  MAX_SCENE_DRIFT: 10,
  MAX_GENERATIVE_ATTEMPTS: 2,
  MAX_ALPHA_SEMI_RATIO: 0.35,
  // --- composite judge (0-10)
  MIN_FIDELITY: 7,
  MIN_SCALE: 7,
  MIN_PERSPECTIVE: 6,
  MIN_GROUNDING: 6,
  MIN_LIGHTING: 6,
} as const;
