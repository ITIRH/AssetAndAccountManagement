import { NextResponse } from 'next/server';
import { getLiveEmployees } from '@/lib/liveBackend';

export const dynamic = 'force-dynamic';

export async function GET() {
  const data = await getLiveEmployees();
  return NextResponse.json(data, { headers: { 'Cache-Control': 'no-store' } });
}
