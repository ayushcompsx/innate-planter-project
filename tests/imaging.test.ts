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
