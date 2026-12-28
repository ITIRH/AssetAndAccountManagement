import { NextRequest, NextResponse } from 'next/server';
import { getManualDocumentById, searchManuals } from '@/lib/manualIndexer';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(request: NextRequest) {
  try {
    const { searchParams } = new URL(request.url);
    const docId = searchParams.get('docId')?.trim();

    if (docId) {
      const document = await getManualDocumentById(docId);
      if (!document) {
        return NextResponse.json({ error: 'Manual document not found.' }, { status: 404 });
      }
      return NextResponse.json({ document });
    }

    const q = searchParams.get('q') || '';
    const category = searchParams.get('category') || '';
    const ext = searchParams.get('ext') || '';
    const limitParam = parseInt(searchParams.get('limit') || '50', 10);
    const limit = Number.isFinite(limitParam) ? limitParam : 50;

    const payload = await searchManuals({
      query: q,
      category,
      ext,
      limit,
    });

    return NextResponse.json(payload);
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Failed to search IT manuals.';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
