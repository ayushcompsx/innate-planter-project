import Link from 'next/link';

export function Mark({ size = 20 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden>
      <path d="M12 21v-9" stroke="#fff" strokeWidth="2.4" strokeLinecap="round" />
      <path d="M12 13c0-4 2.5-6.5 7-6.5 0 4-2.5 6.5-7 6.5Z" fill="#fff" />
      <path d="M12 15c0-3-2-5-6-5 0 3 2 5 6 5Z" fill="#fff" fillOpacity=".7" />
    </svg>
  );
}

export function Brand() {
  return (
    <Link href="/" className="brand" aria-label="Stoop home">
      <span className="mark"><Mark /></span>Stoop
    </Link>
  );
}

export function Badge({ tone = 'neutral', children }: { tone?: 'ok' | 'bad' | 'run' | 'info' | 'neutral'; children: React.ReactNode }) {
  return <span className={`badge ${tone === 'neutral' ? '' : tone}`}><i />{children}</span>;
}
