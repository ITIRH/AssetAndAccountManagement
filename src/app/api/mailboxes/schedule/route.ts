import { NextRequest, NextResponse } from 'next/server';
import {
  ensureApamaSchedulerStarted,
  getApamaScheduleRuntimeStatus,
  updateApamaScheduleConfig,
} from '@/lib/apamaScheduler';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET() {
  try {
    ensureApamaSchedulerStarted();
    const schedule = getApamaScheduleRuntimeStatus();
    return NextResponse.json(schedule, { headers: { 'Cache-Control': 'no-store' } });
  } catch (err) {
    const message =
      err instanceof Error ? err.message : 'Failed to load APAMA schedule status.';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

export async function PUT(request: NextRequest) {
  try {
    const body = await request.json();
    const updated = updateApamaScheduleConfig({
      enabled: typeof body?.enabled === 'boolean' ? body.enabled : undefined,
      checkTime: typeof body?.checkTime === 'string' ? body.checkTime : undefined,
      unitId: typeof body?.unitId === 'string' ? body.unitId : undefined,
    });
    return NextResponse.json({ ok: true, schedule: updated });
  } catch (err) {
    const message =
      err instanceof Error ? err.message : 'Failed to update APAMA schedule settings.';
    return NextResponse.json({ error: message }, { status: 400 });
  }
}
