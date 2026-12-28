import { NextResponse } from 'next/server';
import { getLiveComputers } from '@/lib/liveBackend';

export const dynamic = 'force-dynamic';

export async function GET() {
  const data = await getLiveComputers();
  return NextResponse.json(data, { headers: { 'Cache-Control': 'no-store' } });
}
