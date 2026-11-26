import { handle } from '@/lib/api';
import { captureFrontage } from '@/lib/pipeline';
import { parseVenue } from '@/lib/validate';

export const maxDuration = 60;

export async function POST(req: Request) {
  return handle(req, async () => captureFrontage(parseVenue(((await req.json().catch(() => null)) as { venue?: unknown } | null)?.venue)));
}
