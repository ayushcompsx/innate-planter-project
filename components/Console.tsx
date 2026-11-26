'use client';

import { useCallback, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { Badge, Brand } from './ui';
import { BeforeAfter, VenueModal } from './VenueModal';
import { bucketReason } from '@/lib/reasons';
import type { CapturedFrame, CompositeAttempt, CompositeResult, FrameAttempt, ShortlistDecision } from '@/lib/types';

export type Stage = 'idle' | 'queued' | 'capturing' | 'compositing' | 'accepted' | 'rejected';
export interface Row {
  d: ShortlistDecision; stage: Stage; frame?: CapturedFrame; capAttempts: FrameAttempt[]; comp?: CompositeResult;
  compAttempts: CompositeAttempt[]; rejectReason?: string;
}
type Filter = 'all' | 'shortlisted' | 'rejected' | 'delivered';

const AREAS = ['Peckham', 'Hackney', 'Brixton', 'Kentish Town', 'Walthamstow', 'Deptford', 'Clapham', 'Islington'];
const TARGET = 3, MAX_TRIES = 12;

async function post<T>(url: string, body: unknown, signal?: AbortSignal): Promise<T> {
  const res = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body), signal });
  const j = await res.json().catch(() => ({}));
  if (!res.ok) throw Object.assign(new Error(j.error ?? `HTTP ${res.status}`), { code: j.code });
  return j as T;
}

const STAGE_BADGE: Record<Stage, { tone: 'ok' | 'bad' | 'run' | 'info' | 'neutral'; label: string }> = {
  idle: { tone: 'neutral', label: 'Not run' }, queued: { tone: 'info', label: 'Queued' }, capturing: { tone: 'run', label: 'Capturing frontage' },
  compositing: { tone: 'run', label: 'Placing planters' }, accepted: { tone: 'ok', label: 'Ready to send' }, rejected: { tone: 'bad', label: 'Auto-rejected' },
};

export default function Console() {
  const [area, setArea] = useState(AREAS[0]);
  const [rows, setRows] = useState<Row[]>([]);
  const [loading, setLoading] = useState(false);
  const [running, setRunning] = useState(false);
  const [error, setError] = useState<{ msg: string; config: boolean } | null>(null);
  const [filter, setFilter] = useState<Filter>('all');
  const [open, setOpen] = useState<string | null>(null);
  const abort = useRef<AbortController | null>(null);

  const patch = useCallback((id: string, p: Partial<Row>) => setRows((rs) => rs.map((r) => (r.d.venue.id === id ? { ...r, ...p } : r))), []);
  const fail = (e: unknown) => setError({ msg: String((e as Error).message), config: (e as { code?: string }).code === 'CONFIG' });

  async function discover() {
    setLoading(true); setError(null); setRows([]);
    try {
      const { decisions } = await post<{ decisions: ShortlistDecision[] }>('/api/discover', { areas: [area] });
      setRows(decisions.map((d) => ({ d, stage: 'idle', capAttempts: [], compAttempts: [] })));
    } catch (e) { fail(e); } finally { setLoading(false); }
  }

  async function runPipeline() {
    abort.current = new AbortController();
    const signal = abort.current.signal;
    setRunning(true); setError(null);
    const queue = rows.filter((r) => r.d.accepted && r.stage === 'idle').slice(0, MAX_TRIES);
    setRows((rs) => rs.map((r) => (queue.some((q) => q.d.venue.id === r.d.venue.id) ? { ...r, stage: 'queued' } : r)));
    let delivered = rows.filter((r) => r.stage === 'accepted').length;
    try {
      for (const q of queue) {
        if (delivered >= TARGET || signal.aborted) break;
        const id = q.d.venue.id;
        patch(id, { stage: 'capturing' });
        const cap = await post<{ frame: CapturedFrame | null; attempts: FrameAttempt[] }>('/api/capture', { venue: q.d.venue }, signal);
        if (!cap.frame) { patch(id, { stage: 'rejected', capAttempts: cap.attempts, rejectReason: 'No usable frontage image after Street View and fallbacks' }); continue; }
        patch(id, { stage: 'compositing', frame: cap.frame, capAttempts: cap.attempts });
        const out = await post<{ result: CompositeResult | null; attempts: CompositeAttempt[]; rejectReason?: string }>(
          '/api/composite', { venue: q.d.venue, imageDataUrl: cap.frame.imageDataUrl, assessment: cap.frame.assessment }, signal);
        if (out.result) { delivered++; patch(id, { stage: 'accepted', comp: out.result, compAttempts: out.attempts }); }
        else patch(id, { stage: 'rejected', compAttempts: out.attempts, rejectReason: out.rejectReason ?? 'Composite failed quality gate' });
      }
    } catch (e) { if (!signal.aborted) fail(e); }
    finally {
      setRows((rs) => rs.map((r) => (r.stage === 'queued' ? { ...r, stage: 'idle' } : r)));
      setRunning(false);
    }
  }

  const stats = useMemo(() => {
    const shortlisted = rows.filter((r) => r.d.accepted).length;
    const processed = rows.filter((r) => r.stage === 'accepted' || r.stage === 'rejected').length;
    const delivered = rows.filter((r) => r.stage === 'accepted').length;
    const buckets = new Map<string, number>();
    const add = (s: string) => buckets.set(bucketReason(s), (buckets.get(bucketReason(s)) ?? 0) + 1);
    rows.forEach((r) => {
      r.d.reasons.forEach(add);
      r.capAttempts.filter((a) => !a.accepted).forEach((a) => a.reasons.forEach(add));
      r.compAttempts.filter((a) => !a.accepted).forEach((a) => a.reasons.forEach(add));
    });
    return { shortlisted, processed, delivered, buckets: [...buckets.entries()].sort((a, b) => b[1] - a[1]).slice(0, 7) };
  }, [rows]);

  const shown = rows.filter((r) => filter === 'all' || (filter === 'shortlisted' && r.d.accepted) || (filter === 'rejected' && (!r.d.accepted || r.stage === 'rejected')) || (filter === 'delivered' && r.stage === 'accepted'));
  const pct = Math.min(100, (stats.delivered / TARGET) * 100);
  const maxBucket = Math.max(1, ...stats.buckets.map((b) => b[1]));
  const current = rows.find((r) => r.d.venue.id === open) ?? null;
  const busy = rows.find((r) => r.stage === 'capturing' || r.stage === 'compositing');

  return (
    <div className="app">
      <aside className="side">
        <Brand />
        <nav aria-label="Console"><a className="on" href="#">Pipeline</a><Link href="/">Overview</Link></nav>
        <p className="foot">Prototype · London only<br />Keys stay server-side.</p>
      </aside>

      <main className="main">
        <div className="page-h">
          <div><p className="eyebrow">Pipeline run</p><h1>Find three doorways worth dressing</h1></div>
          <div className="toolbar">
            <label className="sr" htmlFor="area" style={{ position: 'absolute', left: -9999 }}>Neighbourhood</label>
            <select id="area" className="select" value={area} onChange={(e) => setArea(e.target.value)} disabled={loading || running}>{AREAS.map((a) => <option key={a}>{a}</option>)}</select>
            <button className="btn btn-ghost btn-sm" onClick={discover} disabled={loading || running}>{loading ? 'Searching…' : '1 · Discover venues'}</button>
            {running
              ? <button className="btn btn-ghost btn-sm" onClick={() => abort.current?.abort()}>Stop</button>
              : <button className="btn btn-primary btn-sm" onClick={runPipeline} disabled={stats.shortlisted === 0 || loading}>2 · Run pipeline</button>}
          </div>
        </div>

        {error && (
          <div role="alert" className="alert">
            {error.config ? <><b>Server isn’t configured yet.</b> Add <code>GOOGLE_MAPS_API_KEY</code> and <code>GEMINI_API_KEY</code> in your environment (see README). </> : <><b>Something failed.</b> </>}
            <span>{error.msg}</span>
          </div>
        )}

        <section className="kpis" aria-label="Run summary">
          <div className="card kpi"><small>Candidates found</small><b>{rows.length}</b></div>
          <div className="card kpi"><small>Passed shortlist</small><b>{stats.shortlisted}</b></div>
          <div className="card kpi"><small>Processed</small><b>{stats.processed}</b></div>
          <div className="card kpi hot"><small>Ready to send</small><b>{stats.delivered}<span style={{ opacity: .6, fontSize: '1.2rem' }}> / {TARGET}</span></b></div>
        </section>

        <section className="grid2">
          <div className="card pad">
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <h2 className="h3">Progress</h2>
              {running ? <Badge tone="run">{busy ? `${busy.d.venue.name}` : 'Working'}</Badge> : <Badge tone={stats.delivered >= TARGET ? 'ok' : 'neutral'}>{stats.delivered >= TARGET ? 'Target reached' : 'Idle'}</Badge>}
            </div>
            <div className="progress" role="progressbar" aria-valuenow={Math.round(pct)} aria-valuemin={0} aria-valuemax={100}><div style={{ width: `${pct}%` }} /></div>
            <div className="steps">
              {['Discover', 'Shortlist', 'Capture', 'Place', 'QA gate'].map((s, i) => <Badge key={s} tone={rows.length && i < 2 ? 'ok' : stats.processed && i < 5 ? 'ok' : 'neutral'}>{s}</Badge>)}
            </div>
            {loading && <div style={{ marginTop: 18, display: 'grid', gap: 8 }}><div className="skeleton" /><div className="skeleton" style={{ width: '70%' }} /></div>}
            <p className="fine" style={{ marginTop: 14 }}>The run stops as soon as {TARGET} composites pass the quality gate (max {MAX_TRIES} venues tried) to cap API spend.</p>
          </div>
          <div className="card pad">
            <h2 className="h3">Why venues were rejected</h2>
            {stats.buckets.length === 0 ? <p className="fine" style={{ marginTop: 12 }}>Reasons appear here as the funnel runs.</p> : (
              <div className="bars">{stats.buckets.map(([k, v]) => (
                <div className="bar" key={k} title={`${v} rejection reason${v > 1 ? 's' : ''}`}><span>{k}</span><div className="track"><div className="fill" style={{ width: `${(v / maxBucket) * 100}%` }} /></div><b>{v}</b></div>
              ))}</div>
            )}
          </div>
        </section>

        <section className="card" aria-label="Venues">
          <div className="pad" style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between' }}>
            <h2 className="h3">Venues</h2>
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
              {(['all', 'shortlisted', 'rejected', 'delivered'] as Filter[]).map((f) => <button key={f} className="chip" aria-pressed={filter === f} onClick={() => setFilter(f)}>{f[0].toUpperCase() + f.slice(1)}</button>)}
            </div>
          </div>
          {rows.length === 0 && !loading ? (
            <div className="empty"><div className="mark"><svg width="28" height="28" viewBox="0 0 24 24" fill="#fff"><path d="M12 21v-9" stroke="#fff" strokeWidth="2.4" strokeLinecap="round" /><path d="M12 13c0-4 2.5-6.5 7-6.5 0 4-2.5 6.5-7 6.5Z" /></svg></div>
              <h3 className="h3">No venues yet</h3><p>Pick a neighbourhood and press <b>Discover venues</b>.</p></div>
          ) : (
            <div className="table-wrap"><table>
              <thead><tr><th>Venue</th><th>Postcode</th><th>Status</th><th>Why</th><th /></tr></thead>
              <tbody>{shown.map((r) => (
                <tr key={r.d.venue.id} className={r.comp ? 'click' : ''} onClick={() => (r.comp || r.capAttempts.length) && setOpen(r.d.venue.id)}>
                  <td><div style={{ display: 'flex', gap: 12, alignItems: 'center' }}>
                    {r.comp ? <img className="thumb" src={r.comp.imageDataUrl} alt="" /> : <div className="thumb" />}
                    <div><div className="vname">{r.d.venue.name}</div><div className="vsub">{r.d.venue.address.split(',')[0]}</div></div></div></td>
                  <td className="mono">{r.d.venue.postcode ?? '—'}</td>
                  <td>{!r.d.accepted ? <Badge tone="bad">Filtered out</Badge> : <Badge tone={STAGE_BADGE[r.stage].tone}>{STAGE_BADGE[r.stage].label}</Badge>}</td>
                  <td className="reason">{!r.d.accepted ? r.d.reasons.join('; ') : r.rejectReason ?? (r.comp ? `${r.comp.method} composite, ${r.comp.productId.replace('planter-', '')}` : `Shortlist score ${r.d.score}`)}</td>
                  <td>{(r.comp || r.capAttempts.length > 0) && <button className="btn btn-ghost btn-sm" onClick={(e) => { e.stopPropagation(); setOpen(r.d.venue.id); }}>Inspect</button>}</td>
                </tr>))}</tbody>
            </table></div>
          )}
        </section>

        {stats.delivered > 0 && (
          <section style={{ marginTop: 24 }} aria-label="Deliverables">
            <h2 className="h3" style={{ marginBottom: 12 }}>Ready to send</h2>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill,minmax(300px,1fr))', gap: 16 }}>
              {rows.filter((r) => r.comp && r.frame).map((r) => (
                <article key={r.d.venue.id} className="card lift pad" style={{ padding: 14 }}>
                  <BeforeAfter before={r.frame!.imageDataUrl} after={r.comp!.imageDataUrl} />
                  <div className="vname" style={{ marginTop: 10 }}>{r.d.venue.name}</div>
                  <div className="vsub">{r.d.venue.address}</div>
                </article>))}
            </div>
          </section>
        )}
      </main>
      {current && <VenueModal row={current} onClose={() => setOpen(null)} />}
    </div>
  );
}
