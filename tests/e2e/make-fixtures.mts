// Builds before/after fixtures with the REAL compositing code (synthetic shopfront; no network).
import fs from 'node:fs';
import { deterministicComposite, planPlacement } from '../../lib/composite';
import { loadCatalog } from '../../lib/products';
import { assessment, syntheticScene, W, H } from '../helpers';

const A = loadCatalog()[0];
const scene = await syntheticScene();
const { plan } = planPlacement(assessment(), A, W, H);
fs.writeFileSync('tests/e2e/fixtures/before.jpg', scene);
fs.writeFileSync('tests/e2e/fixtures/after.jpg', await deterministicComposite(scene, A, plan!));
