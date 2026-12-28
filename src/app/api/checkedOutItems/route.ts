import { NextResponse } from 'next/server';
import { getLiveCheckedOutItems } from '@/lib/liveBackend';

export const dynamic = 'force-dynamic';

export async function GET() {
  const data = await getLiveCheckedOutItems();
  return NextResponse.json(data, { headers: { 'Cache-Control': 'no-store' } });
}
