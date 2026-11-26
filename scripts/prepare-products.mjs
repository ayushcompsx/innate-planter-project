/**
 * One-off, reproducible product prep (NOT part of the deployed app, so the matting dependency is installed ad hoc):
 *   npm i --no-save @imgly/background-removal-node --onnxruntime-node-install-cuda=skip
 *   NODE_USE_ENV_PROXY=1 node scripts/prepare-products.mjs <dir with the three client photos>
 * Trims the white page margin, then mattes tight crops where background clutter or a passer-by would confuse the model.
 * Output quality is gated at runtime by lib/products.ts#alphaSemiRatio, so a bad matte can never silently ship.
 */
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import sharp from 'sharp';
import { removeBackground } from '@imgly/background-removal-node';

const CROPS = {
  'planter-b-corten-stack': { left: 360, top: 330, width: 540, height: 1000 },
  'planter-c-white-tall': { left: 540, top: 560, width: 290, height: 560 },
};
const refs = 'assets/products/reference';
fs.mkdirSync('assets/products/cutouts', { recursive: true });
for (const f of fs.readdirSync(refs)) {
  const name = f.replace('.jpg', '');
  let src = path.resolve(refs, f);
  if (CROPS[name]) { src = `/tmp/${name}.crop.png`; await sharp(path.resolve(refs, f)).extract(CROPS[name]).png().toFile(src); }
  const blob = await removeBackground(pathToFileURL(src).href, { model: 'medium', output: { format: 'image/png' } });
  fs.writeFileSync(`assets/products/cutouts/${name}.png`, Buffer.from(await blob.arrayBuffer()));
  console.log('cutout', name);
}
