import { NextRequest, NextResponse } from 'next/server';
import { isAuthRequiredMessage, syncApamaUnitAccountsFromEdge } from '@/lib/apamaMailboxes';
import type { ApamaCheckTrigger } from '@/lib/apamaHistory';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function POST(request: NextRequest) {
  try {
    let unitId: string | undefined;
    let interactive = false;
    let noFallback = false;
    let trigger: ApamaCheckTrigger = 'manual';

    try {
      const body = await request.json();
      if (typeof body?.unitId === 'string' && body.unitId.trim()) {
        unitId = body.unitId.trim();
      }
      interactive = Boolean(body?.interactive);
      noFallback = Boolean(body?.noFallback);
      if (
        body?.trigger === 'manual' ||
        body?.trigger === 'daily-auto' ||
        body?.trigger === 'script'
      ) {
        trigger = body.trigger;
      }
    } catch {
      // Optional JSON body
    }

    const result = await syncApamaUnitAccountsFromEdge({
      unitId,
      interactive,
      noFallback,
      trigger,
    });

    return NextResponse.json({
      ok: true,
      ...result,
    });
  } catch (err) {
    const message =
      err instanceof Error
        ? err.message
        : 'Failed to sync live APAMA Unit Accounts list.';
    const authRequired = isAuthRequiredMessage(message);
    return NextResponse.json(
      { error: message, authRequired },
      { status: authRequired ? 401 : 500 }
    );
  }
}
