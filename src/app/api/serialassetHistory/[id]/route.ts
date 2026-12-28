import { NextRequest, NextResponse } from 'next/server';
import { getLiveSerialHistory, getLiveComputers, getLiveAssetHistory } from '@/lib/liveBackend';
import { mockAssetTransactions } from '@/lib/mockData';
import { AssetTransaction } from '@/lib/types';


export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const { id } = await params;

  // 1. Fetch from live backend
  const liveHistory = await getLiveSerialHistory(id);
  if (liveHistory.length > 0) {
    return NextResponse.json(liveHistory);
  }

  // 2. Find in live computers by serial
  const computers = await getLiveComputers();
  const found = computers.find(c => c.serial_number && c.serial_number.toLowerCase() === id.toLowerCase());
  if (found) {
    const byTag = await getLiveAssetHistory(found.id);
    if (byTag.length > 0) {
      return NextResponse.json(byTag);
    }

    const generated: AssetTransaction[] = [
      {
        trans_description: "Initial Register",
        asset_tag: found.id,
        trans_date: found.purchase_date,
        asset_description: found.asset_description,
        serial_number: found.serial_number,
        first_name: found.employee_name ? found.employee_name.trim().split(/\s+/)[0] : null,
        last_name: found.employee_name ? found.employee_name.trim().split(/\s+/).slice(1).join(' ') : null,
        code: found.location,
        purchase_date: found.purchase_date,
        description: "IT - Laptops",
        note_text: `Serial record for ${found.serial_number}`,
        updated_by: "System Admin"
      }
    ];
    return NextResponse.json(generated);
  }

  return NextResponse.json([]);
}
