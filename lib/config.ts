export class ConfigError extends Error {}

function required(name: string): string {
  const v = process.env[name];
  if (!v) throw new ConfigError(`Missing environment variable ${name}. See .env.example.`);
  return v;
}
function int(name: string, fallback: number): number {
  const n = Number.parseInt(process.env[name] ?? '', 10);
  return Number.isFinite(n) && n > 0 ? n : fallback;
}

export const cfg = {
  mapsKey: () => required('GOOGLE_MAPS_API_KEY'),
  geminiKey: () => required('GEMINI_API_KEY'),
  visionModel: () => process.env.GEMINI_VISION_MODEL ?? 'gemini-2.5-flash',
  imageModel: () => process.env.GEMINI_IMAGE_MODEL ?? 'gemini-3.1-flash-image',
  targetVenues: () => int('TARGET_VENUES', 3),
  maxCandidates: () => int('MAX_CANDIDATES_TO_TRY', 12),
};
