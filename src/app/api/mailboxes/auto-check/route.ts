import { NextResponse } from 'next/server';
import {
  getApamaScheduleRuntimeStatus,
  triggerDailyCheckIfNeededOnVisit,
} from '@/lib/apamaScheduler';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function POST() {
  try {
    const outcome = triggerDailyCheckIfNeededOnVisit();
    const schedule = getApamaScheduleRuntimeStatus();
    return NextResponse.json(
      {
        ok: true,
        ...outcome,
        schedule,
      },
      { headers: { 'Cache-Control': 'no-store' } }
    );
  } catch (err) {
    const message =
      err instanceof Error ? err.message : 'Failed to trigger daily APAMA check.';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
