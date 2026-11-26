import { test } from 'node:test';
import assert from 'node:assert/strict';
import { summarise, slugOf, type RunFile } from '../lib/summary';

const run: RunFile = {
  at: '2026-11-26T22:00:00Z', areas: ['Hackney'], counts: { candidates: 50, shortlisted: 40, tried: 3 },
  delivered: [],
  rejected: [{ name: 'Costa', stage: 'shortlist', reasons: ['chain: Costa'] }, { name: 'Pret', stage: 'shortlist', reasons: ['chain: Pret'] }],
  log: [
    { venue: { name: 'A Cafe' }, cap: { attempts: [{ source: 'streetview', accepted: false, reasons: ['entrance occluded (100%)', 'frontage already dressed (bareness 0/10, 0 planters)'] }] } },
    { venue: { name: 'Running Late Coffee' }, cap: { source: 'streetview', attempts: [{ source: 'streetview', accepted: true, reasons: [] }] }, comp: { attempts: [{ method: 'generative', accepted: false, reasons: ['perspective 4/10', 'grounding/shadow 4/10'] }] } },
    { venue: { name: 'B | Bar' }, cap: { attempts: [{ source: 'places_photo', accepted: false, reasons: ['only 0.4 m clear pavement'] }] } },
  ],
};

test('summary funnel numbers are computed from the run file, and a zero-delivery run says so', () => {
  const s = summarise(run, { nearMissDir: 'docs/near-misses' });
  assert.equal(s.funnel.candidatesFound, 50);
  assert.equal(s.funnel.triedFullPipeline, 3);
  assert.equal(s.funnel.capturedUsableFrame, 1);
  assert.equal(s.funnel.failedToCaptureUsableFrame, 2);
  assert.equal(s.funnel.delivered, 0);
  assert.match(s.markdown, /\*\*0 \/ 3\*\*/);
  assert.deepEqual(s.nearMissVenues, ['Running Late Coffee']);
  assert.match(s.markdown, /near-misses\/running-late-coffee\.jpg/);
  assert.match(s.markdown, /not\*\* as delivered/);
});

test('summary escapes table pipes and works on an older run file with no counts', () => {
  const { counts, ...old } = run;
  const s = summarise(old as RunFile);
  assert.ok(!/\| B \| Bar/.test(s.markdown));
  assert.equal(s.funnel.candidatesFound, -1);
  assert.match(s.markdown, /not recorded in this run file/);
  assert.equal(slugOf('Teal by Sally Abé'), 'teal-by-sally-ab-');
});
