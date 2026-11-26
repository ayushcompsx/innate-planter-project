'use client';

import { useEffect, useRef, useState } from 'react';
import { Badge } from './ui';
import type { Row } from './Console';

export function BeforeAfter({ before, after }: { before: string; after: string }) {
  const [p, setP] = useState(50);
  const ref = useRef<HTMLDivElement>(null);
  const move = (clientX: number) => {
    const r = ref.current!.getBoundingClientRect();
    setP(Math.min(100, Math.max(0, ((clientX - r.left) / r.width) * 100)));
  };
  return (
    <div ref={ref} className="ba" style={{ ['--p' as string]: `${p}%` }} onPointerMove={(e) => e.buttons === 1 && move(e.clientX)} onPointerDown={(e) => move(e.clientX)}>
      <img src={before} alt="Original frontage" />
      <img className="after" src={after} alt="Frontage with planters (illustrative composite)" />
      <div className="handle" />
      <span className="tag" style={{ left: 12 }}>Today</span><span className="tag" style={{ right: 12 }}>With planters</span>
      <input type="range" min={0} max={100} value={p} onChange={(e) => setP(+e.target.value)} aria-label="Compare before and after" style={{ position: 'absolute', inset: 'auto 0 0 0', opacity: 0, height: 24 }} />
    </div>
  );
}

const SCORES: [keyof NonNullable<Row['comp']>['scores'], string][] = [['fidelity', 'Fidelity'], ['scale', 'Scale'], ['perspective', 'Perspective'], ['grounding', 'Grounding'], ['lighting', 'Lighting']];

export function VenueModal({ row, onClose }: { row: Row; onClose: () => void }) {
  useEffect(() => {
    const k = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', k);
    return () => window.removeEventListener('keydown', k);
  }, [onClose]);
  const v = row.d.venue;
  return (
    <div className="scrim" onClick={onClose}>
      <div className="modal" role="dialog" aria-modal="true" aria-label={v.name} onClick={(e) => e.stopPropagation()}>
        <div className="modal-h">
          <div><h2 className="h3" style={{ fontSize: '1.6rem' }}>{v.name}</h2><p className="vsub">{v.address}</p></div>
          <button className="x" onClick={onClose} aria-label="Close">X</button>
        </div>
        <div className="modal-b">
          <div>
            {row.comp && row.frame ? <>
              <BeforeAfter before={row.frame.imageDataUrl} after={row.comp.imageDataUrl} />
              <p className="fine" style={{ marginTop: 10 }}>Illustrative concept: AI-assisted composite of the client’s real planter ({row.comp.productId}) at {row.comp.pxPerMetre.toFixed(0)} px/m. Source: {row.frame.source.replace('_', ' ')} · {row.frame.attribution}{row.frame.imageryDate ? ` · imagery ${row.frame.imageryDate}` : ''}.</p>
              <a className="btn btn-primary btn-sm" style={{ marginTop: 12 }} href={row.comp.imageDataUrl} download={`${v.name.replace(/\W+/g, '-')}-planters.jpg`}>Download visual</a>
            </> : row.frame ? <img src={row.frame.imageDataUrl} alt="Captured frontage" style={{ borderRadius: 20 }} /> : <div className="empty">No frame passed the capture gate.</div>}
          </div>
          <div>
            {row.comp && <>
              <h3 className="h3">Quality gate</h3>
              {SCORES.map(([k, label]) => { const s = row.comp!.scores[k] as number; return (
                <div className="score" key={k}><span>{label}</span><div className="track"><div className={`fill ${s < 7 ? 'low' : ''}`} style={{ width: `${s * 10}%` }} /></div><b>{s}</b></div>); })}
              <p className="fine">{row.comp.scores.summary}</p>
            </>}
            <h3 className="h3" style={{ marginTop: 18 }}>Capture attempts</h3>
            <ul className="timeline">{row.capAttempts.map((a, i) => <li key={i} className={a.accepted ? 'ok' : ''}><b>{a.source.replace('_', ' ')}</b> · {a.label}<br /><span className="fine">{a.accepted ? 'Accepted' : a.reasons.join('; ')}</span></li>)}</ul>
            {row.compAttempts.length > 0 && <>
              <h3 className="h3" style={{ marginTop: 18 }}>Composite attempts</h3>
              <ul className="timeline">{row.compAttempts.map((a, i) => <li key={i} className={a.accepted ? 'ok' : ''}><Badge tone={a.accepted ? 'ok' : 'bad'}>{a.method}</Badge><br /><span className="fine">{a.accepted ? 'Passed gate' : a.reasons.join('; ')}</span></li>)}</ul>
            </>}
          </div>
        </div>
      </div>
    </div>
  );
}
