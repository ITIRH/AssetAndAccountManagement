import { NextRequest, NextResponse } from 'next/server';
import { isAuthRequiredMessage, syncApamaFromEdge } from '@/lib/apamaMailboxes';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function POST(request: NextRequest) {
  try {
    let unit: string | undefined;
    let interactive = false;
    let noFallback = false;

    try {
      const body = await request.json();
      if (typeof body?.unit === 'string' && body.unit.trim()) {
        unit = body.unit.trim();
      }
      interactive = Boolean(body?.interactive);
      noFallback = Boolean(body?.noFallback);
    } catch {
      // Optional JSON body
    }

    const result = await syncApamaFromEdge({ unit, interactive, noFallback });
    return NextResponse.json({
      ok: true,
      ...result,
    });
  } catch (err) {
    const message =
      err instanceof Error ? err.message : 'Failed to sync APAMA mailbox data.';
    const authRequired = isAuthRequiredMessage(message);
    return NextResponse.json(
      { error: message, authRequired },
      { status: authRequired ? 401 : 500 }
    );
  }
}
