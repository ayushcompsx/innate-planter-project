/**
 * Turn outputs/run.json into the honest results section.
 *   npm run summarise            (reads outputs/run.json)
 * Writes docs/results.md, copies the newest debug composite of each near-miss venue to docs/near-misses/,
 * and fills the RESULTS block in design.md. Pure bookkeeping: no API calls, no cost.
 */
import fs from 'node:fs';
import path from 'node:path';
import { summarise, slugOf, type RunFile } from '../lib/summary';

const file = process.argv[2] ?? 'outputs/run.json';
if (!fs.existsSync(file)) { console.error(`No ${file}. Run "npm run pipeline -- <areas>" first.`); process.exit(1); }
const run = JSON.parse(fs.readFileSync(file, 'utf8')) as RunFile;

const nearDir = 'docs/near-misses';
const s = summarise(run, { nearMissDir: nearDir });

fs.mkdirSync(nearDir, { recursive: true });
const dbg = 'outputs/debug';
let copied = 0;
if (fs.existsSync(dbg)) {
  const files = fs.readdirSync(dbg).filter((f) => f.endsWith('-final.jpg')).map((f) => ({ f, t: fs.statSync(path.join(dbg, f)).mtimeMs }));
  for (const name of s.nearMissVenues) {
    const slug = slugOf(name);
    const best = files.filter((x) => x.f.startsWith(slug + '-')).sort((a, b) => b.t - a.t)[0];
    if (best) { fs.copyFileSync(path.join(dbg, best.f), path.join(nearDir, `${slug}.jpg`)); copied++; }
  }
}

fs.writeFileSync('docs/results.md', s.markdown);
const design = fs.readFileSync('design.md', 'utf8');
if (/<!-- RESULTS:START -->/.test(design)) {
  fs.writeFileSync('design.md', design.replace(/<!-- RESULTS:START -->[\s\S]*?<!-- RESULTS:END -->/, `<!-- RESULTS:START -->\n${s.markdown}\n<!-- RESULTS:END -->`));
}
console.log(JSON.stringify(s.funnel));
console.log(`docs/results.md written; ${copied}/${s.nearMissVenues.length} near-miss images copied; design.md results block updated.`);
