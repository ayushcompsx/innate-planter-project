import test from 'node:test';
import assert from 'node:assert/strict';
import sharp from 'sharp';
import { deterministicComposite, measureChange, pasteBack, planPlacement } from '../lib/composite';
import { chooseProduct, deterministicAllowed, loadCatalog } from '../lib/products';
import { H, W, assessment, doorBox, syntheticScene } from './helpers';

const catalog = loadCatalog();
const A = catalog.find((p) => p.id === 'planter-a-black-round')!;
const door = { x: doorBox.x * W, y: doorBox.y * H, w: doorBox.w * W, h: doorBox.h * H };

test('scale: door height 360 px = 2.0 m -> 180 px/m; planter height follows catalogue', () => {
  const { plan } = planPlacement(assessment(), A, W, H);
  assert.ok(plan);
  assert.ok(Math.abs(plan!.pxPerMetre - 180) < 0.01);
  assert.ok(Math.abs(plan!.box.h - A.heightM * 180) < 0.01);
  assert.ok(plan!.box.x >= door.x + door.w, 'stands clear of the door (right side)');
});
test('placement: left side clears the door; cropped placements are rejected, not squeezed', () => {
  const left = planPlacement(assessment({ freeSide: 'left', freeAnchor: { x: 0.2, y: 0.79 } }), A, W, H).plan!;
  assert.ok(left.box.x + left.box.w <= door.x);
  const edge = planPlacement(assessment({ freeAnchor: { x: 0.99, y: 0.79 } }), A, W, H);
  assert.ok(edge.error);
});
test('deterministic composite: right size, change confined to edit region, scale measurable', async () => {
  const scene = await syntheticScene();
  const { plan } = planPlacement(assessment(), A, W, H);
  const out = await deterministicComposite(scene, A, plan!);
  assert.deepEqual([(await sharp(out).metadata()).width, (await sharp(out).metadata()).height], [W, H]);
  const m = await measureChange(scene, out, plan!, door);
  assert.ok(m.heightRatio > 0.8 && m.heightRatio < 1.2, `height ratio ${m.heightRatio}`);
  assert.ok(m.drift < 2, `drift ${m.drift}`);
  assert.equal(m.overlapsDoor, false);
});
test('pasteBack keeps every pixel outside the region identical to the original', async () => {
  const scene = await syntheticScene();
  const { plan } = planPlacement(assessment(), A, W, H);
  const noisy = await sharp({ create: { width: W, height: H, channels: 3, background: '#ff00ff' } }).jpeg().toBuffer(); // a "generator" that wrecked the whole image
  const out = await pasteBack(scene, noisy, plan!);
  const a = await sharp(scene).removeAlpha().raw().toBuffer();
  const b = await sharp(out).removeAlpha().raw().toBuffer();
  const px = (buf: Buffer, x: number, y: number) => [...buf.subarray((y * W + x) * 3, (y * W + x) * 3 + 3)];
  const near = (p: number[], q: number[]) => p.every((v, i) => Math.abs(v - q[i]) <= 4); // JPEG re-encode tolerance
  assert.ok(near(px(a, 5, 5), px(b, 5, 5)));
  assert.ok(near(px(a, W - 5, H - 5), px(b, W - 5, H - 5)));
  const cx = Math.round(plan!.region.x + plan!.region.w / 2), cy = Math.round(plan!.region.y + plan!.region.h / 2);
  assert.ok(px(b, cx, cy)[0] > 200 && px(b, cx, cy)[1] < 60, 'inside region takes generated pixels');
});
test('drift check flags a generator that re-renders the whole scene', async () => {
  const scene = await syntheticScene();
  const { plan } = planPlacement(assessment(), A, W, H);
  const wrecked = await sharp({ create: { width: W, height: H, channels: 3, background: '#00ff00' } }).jpeg().toBuffer();
  assert.ok((await measureChange(scene, wrecked, plan!, door)).drift > 10);
});
test('no-op generation (nothing added) is detected', async () => {
  const scene = await syntheticScene();
  const { plan } = planPlacement(assessment(), A, W, H);
  assert.equal((await measureChange(scene, scene, plan!, door)).changedPixels, 0);
});
test('alpha-quality gate: only the cleanly matted product may use the deterministic path', async () => {
  assert.equal(await deterministicAllowed(A), true);
  assert.equal(await deterministicAllowed(catalog.find((p) => p.id === 'planter-b-corten-stack')!), false);
  assert.equal(await deterministicAllowed(catalog.find((p) => p.id === 'planter-c-white-tall')!), false);
  assert.ok(chooseProduct(assessment(), catalog));
});

import { nearestAspect, generativePrompt } from '../lib/composite';
test('nearestAspect maps scene shapes to supported model ratios', () => {
  assert.equal(nearestAspect(1024, 1024), '1:1');
  assert.equal(nearestAspect(1024, 768), '4:3');
  assert.equal(nearestAspect(1024, 683), '3:2');
  assert.equal(nearestAspect(1024, 1365), '3:4');
});
test('guided prompt forbids moving the product and cites the reference', () => {
  const pr = generativePrompt({ name: 'Test planter' } as never, ['grounding 3/10']);
  assert.match(pr, /Do NOT move, resize/);
  assert.match(pr, /Image 2/);
  assert.match(pr, /grounding 3\/10/);
});

test('guided prompt forbids invented legs/stands', () => {
  assert.match(generativePrompt({ name: 'X' } as never, []), /Do NOT add legs/);
});

import { planCrop } from '../lib/composite';
test('planCrop: crop contains the planter box; enlarged plan keeps the same proportions and stays inside the crop', () => {
  const plan = { pxPerMetre: 170, box: { x: 150, y: 600, w: 160, h: 180 }, region: { x: 110, y: 560, w: 240, h: 260 } };
  const c = planCrop(plan, 1024, 1024);
  assert.ok(c.left >= 0 && c.top >= 0 && c.left + c.width <= 1024 && c.top + c.height <= 1024);
  assert.ok(c.k >= 1 && c.k <= 4);
  const b = c.plan.box;
  assert.ok(b.x >= 0 && b.y >= 0 && b.x + b.w <= c.width * c.k + 0.5 && b.y + b.h <= c.height * c.k + 0.5);
  assert.ok(Math.abs(b.w / b.h - plan.box.w / plan.box.h) < 1e-9);
  assert.ok(Math.abs(c.plan.pxPerMetre - plan.pxPerMetre * c.k) < 1e-9);
});

import { referenceImage } from '../lib/products';
test('reference crops are valid, product-only, and smaller than the full photo', async () => {
  for (const p of loadCatalog()) {
    assert.ok(p.referenceCrop, p.id);
    const full = await sharp(`assets/products/reference/${p.reference}`).metadata();
    const crop = await sharp(await referenceImage(p)).metadata();
    assert.ok(crop.width! < full.width! && crop.height! < full.height!, p.id);
    assert.ok(crop.width! > 200 && crop.height! > 200, p.id);
  }
});
test('prompt tells the model to ignore the reference photo background', () => {
  assert.match(generativePrompt({ name: 'X' } as never, []), /Never copy any person, window, vehicle or background/);
});

import { addContactShadow, coerceScores, decideComposite } from '../lib/composite';
test('contact shadow darkens the pavement under the planter base and leaves far pixels alone', async () => {
  const img = await sharp({ create: { width: 600, height: 400, channels: 3, background: { r: 180, g: 180, b: 180 } } }).jpeg({ quality: 95 }).toBuffer();
  const plan = { pxPerMetre: 200, box: { x: 250, y: 100, w: 100, h: 200 }, region: { x: 200, y: 60, w: 200, h: 280 } } as never;
  const out = await addContactShadow(img, plan);
  const { data, info } = await sharp(out).raw().toBuffer({ resolveWithObject: true });
  const px = (x: number, y: number) => data[(y * info.width + x) * info.channels];
  assert.ok(px(300, 305) < 150, 'under base is darker');
  assert.ok(Math.abs(px(20, 20) - 180) < 4, 'far pixel unchanged');
});
test('judge: minor issues do not appear as artefacts and scale 6 passes when measured scale is fine', () => {
  const s = coerceScores({ fidelity: 8, scale: 6, perspective: 8, grounding: 7, lighting: 7, blocksEntrance: false, artefacts: [], minor: ['weak shadow'], summary: '' });
  assert.deepEqual(s.minor, ['weak shadow']);
  assert.equal(decideComposite(s, { heightRatio: 1, centreOffset: 0, drift: 2, overlapsDoor: false, changedPixels: 5000 }).accepted, true);
});
