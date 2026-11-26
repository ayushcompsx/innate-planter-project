import { handle } from '@/lib/api';
import { discoverVenues, shortlist } from '@/lib/places';
import { parseDiscoverBody } from '@/lib/validate';

export const maxDuration = 60;

export async function POST(req: Request) {
  return handle(req, async () => {
    const { areas } = parseDiscoverBody(await req.json().catch(() => null));
    const decisions = shortlist(await discoverVenues(areas));
    return { total: decisions.length, decisions: decisions.slice(0, 60) };
  });
}
