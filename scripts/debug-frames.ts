/**
 * Debug helper: for ONE venue, save the exact Street View frames the pipeline sends to the vision model
 * and print the model's raw JSON answer, so you can see what it sees. Never prints API keys.
 *   npm run debug -- "BOBO"          (matches venue name, case-insensitive substring)
 *   npm run debug -- "BOBO" Peckham
 */
import fs from 'node:fs';
import path from 'node:path';
import sharp from 'sharp';
import { discoverVenues, LONDON_AREAS } from '../lib/places';
import { getPanoCandidates, planAllAttempts, fetchImage } from '../lib/streetview';
import { askJson } from '../lib/gemini';
import { frontagePrompt } from '../lib/frontage';

for (const f of ['.env.local', '.env']) {
  if (fs.existsSync(f)) for (const l of fs.readFileSync(f, 'utf8').split('\n')) {
    const m = /^([A-Z_]+)=(.*?)\s*(#.*)?$/.exec(l.trim());
    if (m && !process.env[m[1]]) process.env[m[1]] = m[2];
  }
}

async function main() {
  const [needle, areaArg] = process.argv.slice(2);
  if (!needle) throw new Error('usage: npm run debug -- "<part of venue name>" [Area]');
  const area = areaArg && areaArg in LONDON_AREAS ? areaArg : 'Peckham';
  const venue = (await discoverVenues([area])).find((v) => v.name.toLowerCase().includes(needle.toLowerCase()));
  if (!venue) throw new Error(`no venue matching "${needle}" in ${area}`);
  console.log(`Venue: ${venue.name} | ${venue.address} | lat ${venue.lat}, lng ${venue.lng}`);

  const pano = await getPanoCandidates(venue);
  if (!pano.metas.length) { console.log('No usable Street View panorama:', pano.reason); return; }
  pano.metas.forEach((m) => console.log(`Panorama: ${m.panoId} | camera at ${m.lat}, ${m.lng} | imagery date ${m.date}`));

  const out = path.resolve('outputs/debug');
  fs.mkdirSync(out, { recursive: true });
  const slug = venue.name.toLowerCase().replace(/\W+/g, '-').slice(0, 30);
  let i = 0;
  for (const a of planAllAttempts(pano.metas, venue)) {
    i++;
    const raw = await fetchImage(a.url);
    const meta = await sharp(raw).metadata();
    const file = path.join(out, `${slug}-streetview-${i}.jpg`);
    fs.writeFileSync(file, raw);
    console.log(`\n[${i}] ${a.label} -> saved ${file} (${meta.width}x${meta.height}, ${raw.length} bytes)`);
    try {
      const json = await askJson(frontagePrompt(venue), [{ mime: 'image/jpeg', data: raw }]);
      console.log('Gemini raw answer:\n' + JSON.stringify(json, null, 1));
    } catch (e) {
      console.log('Gemini error:', String(e).slice(0, 300));
    }
  }
  console.log('\nOpen the saved .jpg files and check they show the shopfront.');
}
main().catch((e) => { console.error(String(e).replace(/key=[^&\s"]+/g, 'key=***')); process.exit(1); });
