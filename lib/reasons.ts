const BUCKETS: [RegExp, string][] = [
  [/chain|repeats across|too large|touristy/i, 'Chain / not independent'],
  [/few reviews|postcode|street-facing|fallback imagery/i, 'Weak venue signals'],
  [/coverage|pano|imagery .* old|metadata/i, 'No usable Street View'],
  [/oblique|occlu|cropped|too small|quality|not clearly visible|door/i, 'Poor framing'],
  [/already dressed/i, 'Already dressed'],
  [/face|privacy/i, 'Privacy (faces)'],
  [/signage|wrong building/i, 'Wrong building'],
  [/pavement|anchor|fit/i, 'No room for planters'],
  [/fidelity|scale|perspective|grounding|lighting|artefact|measured|drift|blocks|overlaps|not where|no visible/i, 'Composite QA'],
];

export function bucketReason(r: string): string {
  return BUCKETS.find(([re]) => re.test(r))?.[1] ?? 'Other';
}
