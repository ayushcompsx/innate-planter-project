import { NextResponse } from 'next/server';

/** Reports which keys are configured (never their values) so a deployment can be sanity-checked. */
export function GET() {
  return NextResponse.json({ ok: true, googleMaps: !!process.env.GOOGLE_MAPS_API_KEY, gemini: !!process.env.GEMINI_API_KEY });
}
