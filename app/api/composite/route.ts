import { handle } from '@/lib/api';
import { compositeVenue } from '@/lib/pipeline';
import { parseCompositeBody } from '@/lib/validate';

export const maxDuration = 120;

export async function POST(req: Request) {
  return handle(req, async () => {
    const b = parseCompositeBody(await req.json().catch(() => null));
    return compositeVenue(b.venue, b);
  });
}
