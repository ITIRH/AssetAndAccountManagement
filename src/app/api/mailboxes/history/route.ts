import { NextResponse } from 'next/server';
import { buildHistoryViewPayload, readOrInitHistoryStore } from '@/lib/apamaHistory';
import {
  ensureApamaSchedulerStarted,
  getApamaScheduleRuntimeStatus,
} from '@/lib/apamaScheduler';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET() {
  try {
    ensureApamaSchedulerStarted();
    const store = readOrInitHistoryStore();
    const schedule = getApamaScheduleRuntimeStatus();
    const payload = buildHistoryViewPayload(store, schedule);
    return NextResponse.json(payload);
  } catch (err) {
    const message =
      err instanceof Error ? err.message : 'Failed to load APAMA mailbox history.';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
