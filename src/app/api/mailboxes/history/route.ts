import { NextRequest, NextResponse } from 'next/server';
import { buildHistoryViewPayload, readOrInitHistoryStore } from '@/lib/apamaHistory';
import {
  ensureApamaSchedulerStarted,
  getApamaScheduleRuntimeStatus,
  triggerDailyCheckIfNeededOnVisit,
} from '@/lib/apamaScheduler';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(request: NextRequest) {
  try {
    const autoCheck = request.nextUrl.searchParams.get('autoCheck') === '1';
    if (autoCheck) {
      // Automatically kick off today's live check in the background when the page first opens
      triggerDailyCheckIfNeededOnVisit();
    } else {
      ensureApamaSchedulerStarted();
    }
    const store = readOrInitHistoryStore();
    const schedule = getApamaScheduleRuntimeStatus();
    const payload = buildHistoryViewPayload(store, schedule);
    return NextResponse.json(payload, { headers: { 'Cache-Control': 'no-store' } });
  } catch (err) {
    const message =
      err instanceof Error ? err.message : 'Failed to load APAMA mailbox history.';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
