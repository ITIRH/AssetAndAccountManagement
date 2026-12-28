import { NextRequest, NextResponse } from 'next/server';
import { rebuildManualIndex } from '@/lib/manualIndexer';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function POST(request: NextRequest) {
  try {
    let force = false;
    try {
      const body = await request.json();
      force = Boolean(body?.force);
    } catch {
      // Optional body
    }

    const runtimeIndex = await rebuildManualIndex(force);
    return NextResponse.json({
      ok: true,
      meta: runtimeIndex.meta,
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Failed to re-index IT Manual folder.';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
