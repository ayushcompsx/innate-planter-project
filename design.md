# Design note: storefront capture & planter visualisation

Stage 1 of 3 · Innate AI developer test. Companion to `README.md` (how to run it). Every number quoted here lives in [`lib/thresholds.ts`](lib/thresholds.ts) so this document and the code cannot drift.

> **Verification status (read first).** The sandbox this was built in could not reach Google or Gemini, so the live API paths were **not executed here**. What *was* executed and passes: 22 unit/integration tests on all the decision logic and image maths, a production build, API validation/error paths, and a Playwright run of the full UI against fixtures. Run `npm run pipeline` once with your keys: it writes the real selected-venue table into the block below and the before/after images into `outputs/`.

## 1. System at a glance

```mermaid
flowchart LR
  A[Places API<br/>text search per area] --> B[Stage-1 shortlist<br/>metadata only, no images]
  B --> C{Street View<br/>metadata}
  C -->|coverage, <45 m, <5 y| D[Frame: heading + FOV<br/>from geometry]
  C -->|no| F
  D --> E{Vision judge<br/>+ code gate}
  E -->|reject| D2[2nd framing<br/>heading ±18°]
  D2 --> E
  E -->|accept| G
  E -->|2 rejects| F[Fallback: Business photos<br/>then venue website]
  F --> E
  G[Scale from door → px/m<br/>choose product, plan box] --> H[Generative edit<br/>reference-conditioned]
  H --> I[Paste-back: only edit region<br/>measure change, vision QA]
  I -->|fail x2| J[Deterministic cutout composite<br/>if cutout passes alpha gate]
  I -->|pass| K[Deliverable]
  J --> K
  J -->|fail| X[Reject venue]
```

Stack: Next.js 15 (App Router) on Vercel, TypeScript, `sharp` for all pixel work, Google Places API (New), Street View Static + Metadata, Gemini (`gemini-2.5-flash` as judge, `gemini-3.1-flash-image` as editor; both overridable by env). Three API routes (`/api/discover`, `/api/capture`, `/api/composite`) are deliberately separate: each fits a serverless time limit and the client orchestrates, so one slow venue never times out the run. The same `lib/pipeline.ts` powers the CLI (`npm run pipeline`) for batch use.

## 2. Automated venue selection

**Source.** Google Places API (New) `searchText`, per neighbourhood, for `cafe`, `restaurant`, `hair_salon`, biased to a 1.5 km circle. Chosen over OSM because it carries review counts, operating status, website and photos, which are the signals needed for independence and for the fallback imagery. OSM/Overpass is the free alternative for the *discovery* step only, since capture still needs imagery.

**Stage 1: shortlist (metadata only, ≈ free).** `shortlist()` in `lib/places.ts`, pure and unit-tested. Reject if:

| Signal | Rule | Why |
|---|---|---|
| Chain | name in a known-chain list, or the same normalised name appears ≥ 2× in the pool | independents only; the pool-repeat rule catches chains the list misses |
| Scale | > 1,500 reviews | tourist/large-format venues are rarely owner-decided on a planter |
| Liveness | < 8 reviews | likely closed/new/not trading |
| Not street-facing hospitality | `lodging`, `shopping_mall`, `supermarket`… | wrong buyer |
| Operational | `businessStatus ≠ OPERATIONAL` | dropped at ingestion |
| Fallback possible | no photos *and* no website | no second chance if Street View fails |
| Address | no UK postcode | cannot be geolocated reliably / contacted |

Survivors are scored 0–100 (sweet spot 30–400 reviews, rating ≥ 4.2, has website, ≥ 2 photos) and processed best-first. Metadata cannot see whether a frontage is *bare*, so that is the job of stage 2.

**Stage 2: frontage judgement (vision).** The same vision call that gates the frame (§3) also scores `bareness` (0–10, 10 = nothing dressing the entrance) and counts existing planters. Reject if `bareness < 6` or more than one planter already present. So selection and capture share one image pass: no extra cost per venue.

**Stopping rule.** The run stops at 3 delivered venues (max 12 tried) to cap spend.

### Selected venues (generated)

<!-- VENUES:START -->
_Not generated yet. Run `npm run pipeline -- Peckham Hackney` with API keys; this block is replaced with the venues the code selected (name, address, postcode, frame source, composite method) and a tally of everything it rejected and why._
<!-- VENUES:END -->

## 3. Getting the frontage image

**Framing from location + panorama data** (`lib/streetview.ts`, `lib/geo.ts`):

1. **Metadata call** (free) with `source=outdoor`, radius 45 m. Reject if there is no coverage, the pano is > 45 m from the venue, or imagery is older than 5 years (shopfronts change).
2. **Heading** = great-circle bearing from the *pano position* to the *venue point*, so the optical axis points at the door rather than at wherever the car was facing.
3. **FOV** = `2·atan(3.5 m / distance)`, clamped to 45–90°, so ≈ 7 m of frontage fills the frame at any distance. Pitch +5° keeps the door base and fascia in view.
4. **Attempt 2** jitters the heading by ±18°, because Places points sit near, not on, the door.
5. Images are fetched at the free-tier 640 px cap and Lanczos-upscaled to 1,024 px working width (no new detail, but gives the editor and the output a usable canvas; see limitations).

**Accept bar** (`decideFrontage`, every failed criterion is recorded): entrance of *this* venue visible; door box returned, 25–90 % of frame height, base not cropped; facade ≤ 35° off front-on; occlusion ≤ 30 %; image quality ≥ 5/10; bareness ≥ 6/10 and ≤ 1 existing planter; ≥ 0.9 m clear pavement beside the door; no identifiable faces; signage doesn't contradict the venue name (wrong-building guard); not chain signage. Model output is treated as untrusted: `coerceAssessment` clamps ranges and defaults every missing field to the *conservative* value.

**Wrong-way / unclear imagery → fallback ladder** (`lib/pipeline.ts`): Street View (≤ 2 framings) → up to 2 Google Business photos → up to 2 images from the venue's own site (`og:image`, frontage-named `<img>`; SSRF-guarded, ≥ 700 px). **Every rung passes the identical gate.** One or two rejects before falling back is by design: the aim is automation, not perfection.

## 4. Compositing the planters

### Real-world scale
The door is the ruler. The vision judge returns a tight box around the door leaf; UK door leaves are 1.98 m and shopfront doors ~2.0–2.1 m, so we use **2.0 m** (≈ ±5 % error):

```
px_per_metre = door_height_px / 2.0
planter_px   = catalogue_metres × px_per_metre
```

Planters stand beside the door on the same ground plane, so the same px/m applies to first order (the frontal capture heading keeps depth differences small). The baseline `y` is clamped to the door's base line ±4–6 % of frame height so a mis-placed anchor can't float the product. A product that would be cropped by the frame or collide with the door (0.15 m clearance) is *rejected, not squeezed*. Second opinions for the ruler, if the door is occluded: brick course (75 mm gauge), 600 mm paving slabs; next step is a metric depth model.

⚠️ **Assumption to confirm with the client:** product dimensions in `data/products.json` are estimates from the three photos.

### Staying faithful to the real products
Layered, because a prompt alone is not trustworthy:
1. **Reference-conditioned edit**: the editor receives the scene *and the client's actual photo*, with the exact base position and height/width as % of frame, and an instruction not to redesign.
2. **Product selection is rule-based, not generative** (`chooseProduct`): must fit the free pavement; facade tone picks the product.
3. **Edit window + paste-back** (`pasteBack`): only a feathered region around the planned box (box + 25 % sides, 20 % top, 15 % bottom) is taken from the generator; everything else is the original pixels. "Building left unaltered" is guaranteed by construction, not by trusting the model.
4. **Independent measurement** (`measureChange`): compare generated vs original *outside* the window (drift) and *inside* it (changed-pixel bounding box → height ratio vs plan, centre offset, door overlap). This catches a model that ignored the size instruction even when it looks plausible.
5. **Fidelity judge** against the reference photo (0–10).
6. **Deterministic tier** (`deterministicComposite`): the client's real cutout, scaled to plan, brightness-matched to the scene, light blur to match source sharpness, soft contact shadow. Used if both generative tries fail.

**Honest finding on cutouts.** I matted all three reference photos automatically. Planter A (black round) came out clean; B (corten stack) has a translucent palm; C (white tall) was ruined by the pedestrian in front of it. A measurable gate (`alphaSemiRatio` ≤ 0.35: A = 0.26, B = 0.64, C = 0.78) therefore enables the deterministic tier for A only. **Recommendation to the client: send studio cutouts or 3D/CAD for the range**: that removes the weakest link and lifts all three products to the deterministic tier.

### Rejection criteria for a composite (never reaches an owner)
`decideComposite` rejects on any of: fidelity < 7, scale < 7, perspective < 6, grounding/shadow < 6, lighting < 6 (judge scores); blocks door or signage; any listed artefact (duplicates, warped building, altered signage text, extra people, halo); measured height outside 70–140 % of plan; centre > 0.6 planter-widths from plan; overlaps door > 10 %; wider-scene drift > 10 grey levels; nothing visibly added. A failed generative try feeds its reasons into the retry prompt; two failures → deterministic tier → reject venue.

## 5. Imagery rights: my written position
*Engineering position, not legal advice; get counsel before launch.*

- **Who owns what.** The photo is Google's (Street View) or the uploader's (Business photos); the venue owns neither, but is a person/business whose property we depict and whom we'll contact. UK freedom-of-panorama (CDPA s.62) lets *anyone photograph* a building visible from a public place; it does **not** license reusing *Google's* photograph.
- **Google terms are the binding constraint.** Maps Platform terms restrict caching/storing, modifying and redistributing Street View and Places content outside permitted uses, and require attribution. Sending a modified Street View composite to a third party at 5,000+/week is, on my reading, outside what I would rely on. I treat this prototype as **evaluation use only**: images are processed transiently, only `place_id` and derived scores are persisted.
- **Production path, in order of preference:** (1) **owner-supplied photo**: outreach says "send us a photo of your door, we'll show it dressed"; zero rights issue and the best image quality; (2) **own/commissioned capture**; (3) **openly-licensed street imagery** (Mapillary, CC BY-SA 4.0: attribution + share-alike); (4) the venue's own website images *with permission*; (5) Google imagery only under an explicit licence from Google.
- **Personal data (UK GDPR).** Reject any frame with identifiable faces (done in the gate; Business photos are *not* auto-blurred). Retain imagery of non-responders ≤ 30 days, then delete. Provide an opt-out/takedown address on every message.
- **Outreach compliance (PECR).** Email to sole traders/partnerships is treated as to an individual (consent/soft-opt-in rules); limited companies are easier. Segment by legal form, identify the sender, offer opt-out. Prefer post/in-person/LinkedIn where uncertain.
- **Honesty of the visual.** Always label "illustrative concept"; never imply the product is installed, endorsed, or approved by the venue; no altering signage or trademarks (a gate criterion).

## 6. Operating at 5,000+ venues/week
≈ 700/day. Queue + workers (idempotent per `place_id`), Postgres for runs/decisions, object storage for artefacts, per-stage metrics (pass rate per gate, cost per delivered visual). Cost control is structural: free metadata check → cheap vision pass → expensive generation only for frames that passed. **Calibration is the first thing to do**: hand-label ~100 venues once, measure gate precision/recall, tune `lib/thresholds.ts`. Spot-sample 2 % of *accepted* outputs weekly as a drift alarm (the only human step, and it audits rather than selects).

## 7. Known limitations
- Live Google/Gemini paths not executed in the build environment (see top).
- Street View free tier caps at 640 px; the deliverable would be sharper from owner/own photos.
- Single-door ruler assumes the door is the entrance and ~2.0 m; unusual doors skew scale. Depth-aware placement is the next improvement.
- LLM-judge thresholds are untuned; judges can be wrong in both directions.
- Product dimensions are assumed pending the client's spec sheet.
- No persistence layer in the prototype (the UI holds a run in memory; the CLI writes to `outputs/`).
