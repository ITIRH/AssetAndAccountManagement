import { NextResponse } from 'next/server';
import { readApamaCache } from '@/lib/apamaMailboxes';
import { ensureApamaSchedulerStarted } from '@/lib/apamaScheduler';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET() {
  try {
    ensureApamaSchedulerStarted();
    const dataset = readApamaCache();
    return NextResponse.json(dataset);
  } catch (err) {
    const message =
      err instanceof Error ? err.message : 'Failed to load APAMA mailbox records.';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
