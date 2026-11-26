# Stoop: storefront capture & planter visualisation (prototype)

Finds independent London venues with bare frontages, captures a real photo of each entrance, places the client's **actual** planters onto it at the right scale, and refuses to ship anything that fails an automated quality bar.

- **Design note** (approach, selection logic, scale, fallbacks, imagery rights, rejection criteria): [`design.md`](design.md)
- **Live demo:** _add your Vercel URL here after deploying (see "Deploy")_
- **UI:** `/` overview · `/console` runs the pipeline and shows every accept/reject reason

## What it does

1. **Discover**: Google Places text search per London neighbourhood (cafes, restaurants, hair salons).
2. **Shortlist** (no images yet): drop chains, mega-venues, non-trading and un-contactable places; rank the rest.
3. **Capture**: Street View framed by geometry (bearing + FOV) → vision judge + code gate → fallback to Business photos → venue website.
4. **Place**: door height gives px/metre; the client's reference photo drives a generative edit confined to a small window; pixels outside it are untouched; the result is measured and judged; fallback to a deterministic cutout composite; else reject.

## Quick start

```bash
git clone <this repo> && cd innate-planter-viz
npm install
cp .env.example .env.local      # then fill in the two keys
npm run dev                     # http://localhost:3000
```

### API keys needed

| Variable | Where to get it | Enable |
|---|---|---|
| `GOOGLE_MAPS_API_KEY` | Google Cloud Console → Credentials | **Places API (New)**, **Street View Static API** (billing must be on; metadata calls are free) |
| `GEMINI_API_KEY` | Google AI Studio | Gemini API (vision judge + image editing) |

Optional: `GEMINI_VISION_MODEL` (default `gemini-2.5-flash`), `GEMINI_IMAGE_MODEL` (default `gemini-3.1-flash-image`), `TARGET_VENUES` (3), `MAX_CANDIDATES_TO_TRY` (12). Keys are read server-side only and never sent to the browser. `/api/health` reports which are configured (booleans only).

### Run it

- **UI:** `/console` → pick a neighbourhood → *Discover venues* → *Run pipeline*. Click any row to inspect the before/after slider, per-criterion scores, and every capture/composite attempt with its reasons.
- **Headless / to populate `design.md`:**
  ```bash
  npm run pipeline -- Peckham Hackney
  ```
  Writes `outputs/*.before.jpg|after.jpg`, `outputs/run.json` (every decision), `docs/selected-venues.md`, and **fills the selected-venues block in `design.md`**. Do this once with your keys and commit the results.

## Tests

```bash
npm test            # 22 unit/integration tests (logic + real image maths, no network)
npm run typecheck
# UI end-to-end (Playwright + Chrome; API mocked with fixtures built by the real compositing code):
npm run build && npm start -- -p 3100 &
npx tsx tests/e2e/make-fixtures.mts && python3 tests/e2e/ui.py
```

### Verification status (what is and isn't proven)

| Area | Status |
|---|---|
| Shortlist, frame gate, scale maths, placement, paste-back, drift/height measurement, composite gate, product choice, input validation, SSRF guard | ✅ unit-tested (22 tests) |
| Deterministic composite on a synthetic scene | ✅ tested + visually inspected |
| Production build, API error paths (400/503), UI flow, modal, filters, responsive overflow | ✅ built and exercised |
| **Live Google Places / Street View / Gemini calls** | ⚠️ **written to the documented APIs but not run**: the build sandbox could not reach them. First run with real keys may need prompt/threshold tuning |
| Vercel deployment | ⚠️ not performed from the build environment (no credentials); steps below |

## Deploy (Vercel)

1. Push this repo to GitHub.
2. Vercel → *Add New Project* → import the repo (framework: Next.js, defaults are correct).
3. *Settings → Environment Variables*: add `GOOGLE_MAPS_API_KEY` and `GEMINI_API_KEY` (Production + Preview).
4. Deploy, then open `/api/health` (expect both `true`) and `/console`.

Notes: `/api/composite` can take 30–90 s (up to two image generations + judging) and sets `maxDuration = 120`; use a plan/Fluid-compute setting that allows it, or lower `MAX_GENERATIVE_ATTEMPTS` in `lib/thresholds.ts`. Restrict the Google key (HTTP referrer isn't applicable server-side; use API restrictions to the two APIs) and set a billing budget alert: the endpoints are unauthenticated in this prototype (a best-effort per-IP rate limit, `RATE_LIMIT_PER_10MIN`, default 40, is built in).

## Assumptions

- Door height = **2.0 m** (UK door leaf 1.98 m; shopfronts 2.0–2.1 m): ≈ ±5 % scale error.
- **Product dimensions** in [`data/products.json`](data/products.json) are estimates from the three photos: _confirm against the client's spec sheet._
- Product cutouts were generated with an off-the-shelf background-remover (not shipped as a dependency). Only planter A passes the automated alpha-quality gate, so only A has a deterministic fallback.
- London = the eight neighbourhoods in `lib/places.ts` (extend freely).

## Project structure

```
app/                 Next.js routes: landing, /console, /api/{discover,capture,composite,health}
components/          Console (orchestration + dashboard), VenueModal (before/after + QA), ui
lib/
  thresholds.ts      every accept/reject number, single source of truth
  places.ts          discovery + stage-1 shortlist
  streetview.ts geo.ts   pano metadata, bearing/FOV framing
  fallback.ts urlSafety.ts   Business photos, website images (SSRF-guarded)
  frontage.ts        vision prompt, defensive parsing, frame accept/reject
  composite.ts       scale, placement, generative + deterministic composite, paste-back, measurement, QA gate
  products.ts        catalogue, product choice, alpha-quality gate
  pipeline.ts        capture ladder + composite ladder
data/products.json   catalogue (assumed dimensions)
assets/products/     client reference photos + cutouts
scripts/run-pipeline.ts   headless run, writes outputs + design.md table
tests/               unit/integration + Playwright UI smoke test
```

## Known limitations & next steps

See `design.md` §7. Headlines: 640 px Street View cap (owner-submitted photos are the better production source); untuned judge thresholds (label ~100 venues and calibrate); studio cutouts/3D from the client would put every product on the deterministic tier; no persistence/queue yet (design.md §6 sketches it); unauthenticated endpoints (add auth + rate limiting before any public exposure).

**Imagery rights:** Street View/Business photos are Google's content with usage limits; this prototype is for evaluation. Read `design.md` §5 before any outreach use.
