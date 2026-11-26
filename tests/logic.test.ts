import test from 'node:test';
import assert from 'node:assert/strict';
import { bearingDeg, fovForDistance, haversineM } from '../lib/geo';
import { extractPostcode, shortlist } from '../lib/places';
import { coerceAssessment, decideFrontage } from '../lib/frontage';
import { decideComposite, coerceScores } from '../lib/composite';
import { chooseProduct, loadCatalog } from '../lib/products';
import { BadRequest, parseCompositeBody, parseDiscoverBody, parseVenue } from '../lib/validate';
import { assertPublicUrl } from '../lib/urlSafety';
import { websiteImageUrls } from '../lib/fallback';
import { assessment } from './helpers';
import type { Venue } from '../lib/types';

const venue = (o: Partial<Venue> = {}): Venue => ({
  id: 'places/x', name: 'Little Fox Cafe', address: '1 High St, London SE15 4AA, UK', postcode: 'SE15 4AA', lat: 51.47, lng: -0.07,
  types: ['cafe'], primaryType: 'cafe', rating: 4.5, ratingCount: 120, websiteUri: 'https://example.com', photoNames: ['places/x/photos/a'], area: 'Peckham', ...o,
});

test('bearing: due east is ~90 and due north is ~0', () => {
  assert.ok(Math.abs(bearingDeg({ lat: 51.5, lng: 0 }, { lat: 51.5, lng: 0.001 }) - 90) < 0.5);
  assert.ok(Math.abs(bearingDeg({ lat: 51.5, lng: 0 }, { lat: 51.501, lng: 0 })) < 0.5);
});
test('haversine ~111 m per 0.001 deg latitude', () => {
  assert.ok(Math.abs(haversineM({ lat: 51.5, lng: 0 }, { lat: 51.501, lng: 0 }) - 111.2) < 1);
});
test('fov narrows with distance and is clamped', () => {
  assert.ok(fovForDistance(8) > fovForDistance(20));
  assert.equal(fovForDistance(1), 90);
  assert.equal(fovForDistance(500), 45);
});
test('postcode extraction + normalisation', () => {
  assert.equal(extractPostcode('12 Rye Ln, London se154aa, UK'), 'SE15 4AA');
  assert.equal(extractPostcode('221B Baker St, London NW1 6XE'), 'NW1 6XE');
  assert.equal(extractPostcode('no postcode here'), null);
});
test('shortlist rejects chains, mega-venues, repeated names; ranks the independent first', () => {
  const pool = [
    venue({ id: 'a' }), venue({ id: 'b', name: 'Starbucks' }), venue({ id: 'c', name: 'Big Tourist Bistro', ratingCount: 9000 }),
    venue({ id: 'd', name: 'Twin Cafe' }), venue({ id: 'e', name: 'Twin Cafe' }), venue({ id: 'f', name: 'Brand New', ratingCount: 2 }),
  ];
  const out = shortlist(pool);
  assert.equal(out[0].venue.id, 'a');
  const by = Object.fromEntries(out.map((d) => [d.venue.id, d]));
  assert.equal(by.b.accepted, false);
  assert.equal(by.c.accepted, false);
  assert.equal(by.d.accepted, false);
  assert.equal(by.f.accepted, false);
  assert.equal(out.filter((d) => d.accepted).length, 1);
});
test('frontage: accepts a good frame, lists every failed criterion otherwise', () => {
  assert.equal(decideFrontage(assessment()).accepted, true);
  const bad = decideFrontage(assessment({ bareness: 3, existingPlanters: 3, identifiableFaces: true, obliqueAngleDeg: 60, freePavementWidthM: 0.3 }));
  assert.equal(bad.accepted, false);
  assert.ok(bad.reasons.length >= 4);
  assert.equal(decideFrontage(assessment({ door: null })).accepted, false);
  assert.equal(decideFrontage(assessment({ door: { x: 0.3, y: 0.6, w: 0.1, h: 0.39 } })).accepted, false); // base cropped
});
test('coerceAssessment is conservative on garbage', () => {
  const a = coerceAssessment('nonsense');
  assert.equal(decideFrontage(a).accepted, false);
  assert.equal(coerceAssessment({ bareness: 99, door: { x: 2, y: 0, w: 0.1, h: 0.4 } }).bareness, 10);
});
test('composite decision gates on every score, entrance and measurement', () => {
  const ok = { fidelity: 9, scale: 8, perspective: 8, grounding: 8, lighting: 8, blocksEntrance: false, artefacts: [], summary: '' };
  const m = { heightRatio: 1, centreOffset: 0.1, drift: 2, overlapsDoor: false, changedPixels: 5000 };
  assert.equal(decideComposite(ok, m).accepted, true);
  assert.equal(decideComposite({ ...ok, fidelity: 5 }, m).accepted, false);
  assert.equal(decideComposite(ok, { ...m, heightRatio: 2 }).accepted, false);
  assert.equal(decideComposite(ok, { ...m, drift: 40 }).accepted, false);
  assert.equal(decideComposite(ok, { ...m, overlapsDoor: true }).accepted, false);
  assert.equal(decideComposite(ok, { ...m, changedPixels: 0 }).accepted, false);
  assert.equal(decideComposite(coerceScores(null), m).accepted, false);
});
test('product choice respects free width and facade tone', () => {
  const cat = loadCatalog();
  assert.equal(chooseProduct(assessment({ freePavementWidthM: 0.5 }), cat), null);
  assert.equal(chooseProduct(assessment({ facadeTone: 'light', freePavementWidthM: 2 }), cat)?.id, 'planter-a-black-round');
  assert.equal(chooseProduct(assessment({ facadeTone: 'dark', freePavementWidthM: 2 }), cat)?.id, 'planter-b-corten-stack');
  assert.equal(chooseProduct(assessment({ facadeTone: 'dark', freePavementWidthM: 1 }), cat)?.id, 'planter-c-white-tall');
});
test('request validation', () => {
  assert.throws(() => parseDiscoverBody({ areas: ['Atlantis'] }), BadRequest);
  assert.deepEqual(parseDiscoverBody({ areas: ['Peckham', 'Atlantis'] }).areas, ['Peckham']);
  assert.throws(() => parseVenue({ id: 'x', name: 'n', address: 'a', lat: 10, lng: 10 }), BadRequest);
  assert.throws(() => parseCompositeBody({ imageDataUrl: 'http://evil', venue: venue(), assessment: {} }), BadRequest);
});
test('SSRF guard blocks loopback and non-http schemes', async () => {
  await assert.rejects(assertPublicUrl('http://127.0.0.1/x'));
  await assert.rejects(assertPublicUrl('file:///etc/passwd'));
});
test('website image extraction resolves relative URLs and prefers og:image', async () => {
  const html = '<meta property="og:image" content="/hero.jpg"><img src="/img/shopfront.jpg" alt="x"><img src="/logo.png">';
  const urls = await websiteImageUrls(html, new URL('https://cafe.test/about'));
  assert.deepEqual(urls, ['https://cafe.test/hero.jpg', 'https://cafe.test/img/shopfront.jpg']);
});
import { discoverVenues } from '../lib/places';
import { ConfigError } from '../lib/config';
import { bucketReason } from '../lib/reasons';

test('regression: discovery with no API key fails loudly instead of returning an empty list', async () => {
  const saved = process.env.GOOGLE_MAPS_API_KEY;
  delete process.env.GOOGLE_MAPS_API_KEY;
  try { await assert.rejects(discoverVenues(['Peckham']), ConfigError); }
  finally { if (saved) process.env.GOOGLE_MAPS_API_KEY = saved; }
});
test('rejection reasons bucket into stable categories', () => {
  assert.equal(bucketReason('known chain'), 'Chain / not independent');
  assert.equal(bucketReason('identifiable faces visible (privacy)'), 'Privacy (faces)');
  assert.equal(bucketReason('product fidelity 4/10'), 'Composite QA');
  assert.equal(bucketReason('no outdoor coverage (ZERO_RESULTS)'), 'No usable Street View');
});
import { allow } from '../lib/rateLimit';
test('rate limiter blocks after the limit and recovers after the window', () => {
  const t0 = 1_000_000;
  for (let i = 0; i < 3; i++) assert.equal(allow('ip-a', t0 + i, 3), true);
  assert.equal(allow('ip-a', t0 + 10, 3), false);
  assert.equal(allow('ip-b', t0 + 10, 3), true, 'other clients unaffected');
  assert.equal(allow('ip-a', t0 + 11 * 60 * 1000, 3), true, 'window slides');
});

// ---- multi-vantage Street View selection
import { destinationPoint, bearingGap, haversineM as hav, bearingDeg as brg } from '../lib/geo';
import { pickVantagePanos } from '../lib/streetview';
import type { Venue as V2 } from '../lib/types';

test('destinationPoint moves the requested distance along the bearing', () => {
  const a = { lat: 51.474, lng: -0.0827 };
  for (const b of [0, 90, 180, 270, 45]) {
    const p = destinationPoint(a, b, 22);
    assert.ok(Math.abs(hav(a, p) - 22) < 0.3);
    assert.ok(bearingGap(brg(a, p), b) < 0.5);
  }
});

test('pickVantagePanos keeps distinct bearings, nearest first, capped at MAX_PANOS', () => {
  const venue = { lat: 51.474, lng: -0.0827 } as V2;
  const at = (b: number, d: number, id: string) => ({ panoId: id, date: '2025-04', ...destinationPoint(venue, b, d) });
  const picked = pickVantagePanos([at(280, 20, 'wall-hugging'), at(285, 24, 'same-side'), at(10, 18, 'north'), at(190, 25, 'south'), at(100, 30, 'east'), at(10, 18, 'north')], venue);
  assert.deepEqual(picked.map((p) => p.panoId), ['north', 'wall-hugging', 'south']);
});

// ---- find-then-zoom
import { headingOffsetDeg } from '../lib/geo';
import { coerceLocation, locatePrompt } from '../lib/frontage';

test('headingOffsetDeg: centre is 0, edges are +/- half the FOV, symmetric', () => {
  assert.ok(Math.abs(headingOffsetDeg(0.5, 100)) < 1e-9);
  assert.ok(Math.abs(headingOffsetDeg(1, 100) - 50) < 1e-6);
  assert.ok(Math.abs(headingOffsetDeg(0, 100) + 50) < 1e-6);
  assert.ok(Math.abs(headingOffsetDeg(0.8, 100) + headingOffsetDeg(0.2, 100)) < 1e-9);
  assert.ok(headingOffsetDeg(0.75, 100) < 25 * 1.9 && headingOffsetDeg(0.75, 100) > 20); // perspective: not linear in x
});

test('coerceLocation never trusts malformed or low-confidence model output', () => {
  assert.equal(coerceLocation(null).found, false);
  assert.equal(coerceLocation({ found: true, x: 0.3, confidence: 0.2 }).found, false);
  assert.equal(coerceLocation({ found: 'yes', x: 0.3, confidence: 0.9 }).found, false);
  const ok = coerceLocation({ found: true, x: 1.7, confidence: 0.9 });
  assert.equal(ok.found, true); assert.equal(ok.x, 1);
  assert.match(locatePrompt({ name: 'Cafe X', address: '1 High St', primaryType: 'cafe' } as never), /Cafe X/);
});
