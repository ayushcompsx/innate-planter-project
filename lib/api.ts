import { NextResponse } from 'next/server';
import { ConfigError } from './config';
import { BadRequest } from './validate';
import { allow } from './rateLimit';
import { warn } from './log';

export async function handle(req: Request, fn: () => Promise<unknown>): Promise<NextResponse> {
  const ip = req.headers.get('x-forwarded-for')?.split(',')[0].trim() || 'local';
  if (!allow(ip)) return NextResponse.json({ error: 'Rate limit reached. Try again in a few minutes.' }, { status: 429 });
  try {
    return NextResponse.json(await fn());
  } catch (e) {
    if (e instanceof BadRequest) return NextResponse.json({ error: e.message }, { status: 400 });
    if (e instanceof ConfigError) return NextResponse.json({ error: e.message, code: 'CONFIG' }, { status: 503 });
    warn('api_error', { err: String(e) });
    return NextResponse.json({ error: 'Upstream or internal error', detail: String(e).slice(0, 200) }, { status: 502 });
  }
}
