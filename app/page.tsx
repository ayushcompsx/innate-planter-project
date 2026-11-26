import Link from 'next/link';
import { Brand, Mark } from '@/components/ui';
import { T } from '@/lib/thresholds';

const RULES: [string, string][] = [
  ['Product fidelity', `≥ ${T.MIN_FIDELITY}/10`],
  ['Scale vs door', `≥ ${T.MIN_SCALE}/10`],
  ['Measured height vs plan', `${T.HEIGHT_RATIO_MIN * 100}–${T.HEIGHT_RATIO_MAX * 100}%`],
  ['Scene drift outside edit', `≤ ${T.MAX_SCENE_DRIFT} levels`],
  ['Blocks door or signage', 'never'],
  ['Identifiable faces', 'never'],
];

export default function Landing() {
  return (
    <>
      <header className="nav"><div className="wrap nav-in">
        <Brand />
        <nav className="nav-links" aria-label="Sections"><a href="#how">How it works</a><a href="#gate">Quality gate</a><a href="#rights">Imagery rights</a></nav>
        <Link href="/console" className="btn btn-primary btn-sm">Open console</Link>
      </div></header>

      <main>
        <section className="wrap hero">
          <div>
            <p className="eyebrow">Prospecting engine · London</p>
            <h1 className="display">Every doorway deserves a <span className="hl">planter.</span></h1>
            <p className="lede">Stoop finds independent venues with bare frontages, captures their real entrance and shows the owner exactly how it looks dressed with your planters. No mock-ups by hand.</p>
            <div className="hero-cta">
              <Link href="/console" className="btn btn-primary">Run the pipeline <span aria-hidden>→</span></Link>
              <a href="#how" className="btn btn-ghost">See how it decides</a>
            </div>
          </div>
          <div className="stack" aria-label="The client’s real product photography">
            <figure className="s1"><img src="/products/planter-b-corten-stack.jpg" alt="Corten steel stepped planters with a palm" /></figure>
            <figure className="s2"><img src="/products/planter-a-black-round.jpg" alt="Black round planter with foliage" /></figure>
            <figure className="s3"><img src="/products/planter-c-white-tall.jpg" alt="White tall planters beside a shop door" /></figure>
            <span className="sticker o" style={{ left: '4%', bottom: '12%' }}>door = 2.0 m → scale</span>
            <span className="sticker" style={{ right: '2%', top: '52%', animationDelay: '1s' }}>fidelity ≥ {T.MIN_FIDELITY}/10 ✓</span>
          </div>
        </section>

        <div className="strip"><div className="wrap strip-in">
          <div className="stat"><b>3</b><span>real client products, never re-imagined</span></div>
          <div className="stat"><b>{T.REFERENCE_DOOR_HEIGHT_M.toFixed(1)} m</b><span>door used as the scale ruler</span></div>
          <div className="stat"><b>{T.MAX_GENERATIVE_ATTEMPTS}</b><span>generative tries, then a deterministic fallback</span></div>
          <div className="stat"><b>0</b><span>humans choosing frames</span></div>
        </div></div>

        <section id="how" className="wrap section">
          <p className="eyebrow">How it works</p>
          <h2 className="h2">Find. Frame. Place.</h2>
          <div className="bento">
            <article className="tile t1"><div><span className="num">01 — FIND</span><h3 className="h3" style={{ marginTop: 12 }}>Independent, street-facing, plausible</h3><p>Google Places candidates are scored on chain signals, review volume and fallback imagery before a single image is paid for.</p></div></article>
            <article className="tile t2"><div><span className="num">02 — FRAME</span><h3 className="h3" style={{ marginTop: 12 }}>Aim the camera at the door</h3><p>Bearing from the panorama to the venue sets the heading; distance sets the field of view. A vision judge decides if the frame is usable, else we fall back to Business photos, then the venue’s site.</p></div></article>
            <article className="tile t3"><div><span className="num">03 — SCALE</span><h3 className="h3" style={{ marginTop: 12 }}>The door is the ruler</h3><div className="formula">px/m = <em>door&nbsp;px</em> ÷ 2.0<br />planter&nbsp;px = <em>catalogue&nbsp;m</em> × px/m</div></div></article>
            <article className="tile t4"><div><span className="num">04 — PLACE</span><h3 className="h3" style={{ marginTop: 12, fontSize: '1.7rem' }}>The model edits a window, not the building</h3><p>The generator is given the client’s reference photo and a pixel-exact target size. Only a feathered region around the planter is pasted back, so the rest of the photo is the original, by construction.</p></div><Mark size={36} /></article>
          </div>
        </section>

        <section id="gate" className="wrap" style={{ paddingBottom: 104 }}>
          <div className="gate">
            <div><p className="eyebrow" style={{ color: '#a99f90' }}>Rejection criteria</p><h2 className="h2">Nothing weak reaches an owner.</h2><p className="lede" style={{ marginTop: 20 }}>Every frame and every composite passes a code-enforced bar. Failures are logged by reason, so you can see exactly where the funnel leaks.</p></div>
            <div className="rules">{RULES.map(([k, v]) => <div className="rule" key={k}><span>{k}</span><b>{v}</b></div>)}</div>
          </div>
        </section>

        <section id="rights" className="wrap" style={{ paddingBottom: 24 }}>
          <div className="card pad" style={{ padding: 36 }}>
            <p className="eyebrow">Imagery rights</p>
            <h3 className="h3" style={{ fontSize: '1.6rem', margin: '8px 0 12px' }}>Prototype today, licensed capture in production.</h3>
            <p className="lede" style={{ maxWidth: '52rem' }}>Street View and Business photos are Google’s content and carry usage limits. This prototype uses them transiently for evaluation; the design note sets out the production path (own or licensed capture, consent-first outreach, “illustrative concept” labelling).</p>
          </div>
        </section>

        <section className="cta">
          <h2 className="h2" style={{ maxWidth: 820, margin: '0 auto 32px' }}>See it on three real London doorways.</h2>
          <Link href="/console" className="btn btn-primary">Open the console <span aria-hidden>→</span></Link>
        </section>
      </main>
      <footer className="footer"><div className="wrap footer-in"><span>Stoop · prototype for Innate AI</span><span>Illustrative visuals are AI-assisted composites, not photographs of installed products.</span></div></footer>
    </>
  );
}
