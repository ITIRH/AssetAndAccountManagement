import { NextRequest, NextResponse } from 'next/server';
import { isApamaSyncRunning } from '@/lib/apamaMailboxes';
import {
  closeApamaWebLoginSession,
  getApamaWebLoginFrame,
  sendApamaWebLoginInput,
  startApamaWebLoginSession,
} from '@/lib/apamaWebLogin';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET() {
  try {
    const frame = await getApamaWebLoginFrame();
    return NextResponse.json(frame, { headers: { 'Cache-Control': 'no-store' } });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Failed to fetch login screen.';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

export async function POST(request: NextRequest) {
  try {
    const body = await request.json().catch(() => ({}));
    const action = String(body?.action || '').trim();

    if (action === 'start') {
      if (isApamaSyncRunning()) {
        return NextResponse.json(
          { error: 'An APAMA sync is currently in progress. Please wait a few seconds and try again.' },
          { status: 409 }
        );
      }
      const frame = await startApamaWebLoginSession({
        switchAccount: Boolean(body?.switchAccount),
      });
      return NextResponse.json(frame, { headers: { 'Cache-Control': 'no-store' } });
    }

    if (action === 'close') {
      await closeApamaWebLoginSession('closed');
      return NextResponse.json({ ok: true, status: 'closed' });
    }

    if (action === 'click' || action === 'type' || action === 'key' || action === 'scroll') {
      const frame = await sendApamaWebLoginInput({
        action,
        x: typeof body?.x === 'number' ? body.x : undefined,
        y: typeof body?.y === 'number' ? body.y : undefined,
        text: typeof body?.text === 'string' ? body.text : undefined,
        key: typeof body?.key === 'string' ? body.key : undefined,
        deltaY: typeof body?.deltaY === 'number' ? body.deltaY : undefined,
      });
      return NextResponse.json(frame, { headers: { 'Cache-Control': 'no-store' } });
    }

    return NextResponse.json({ error: 'Invalid action.' }, { status: 400 });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'APAMA login action failed.';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
