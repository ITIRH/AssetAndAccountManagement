import { NextRequest, NextResponse } from 'next/server';
import { getLiveAssetHistory, getLiveComputers } from '@/lib/liveBackend';
import { mockAssetTransactions } from '@/lib/mockData';
import { AssetTransaction } from '@/lib/types';


export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const { id } = await params;

  // 1. Fetch from live backend
  const liveHistory = await getLiveAssetHistory(id);
  if (liveHistory.length > 0) {
    return NextResponse.json(liveHistory);
  }

  // 2. Check if asset exists in live computers list
  const computers = await getLiveComputers();
  const found = computers.find(c => c.id.toLowerCase() === id.toLowerCase());
  if (found) {
    const generated: AssetTransaction[] = [
      {
        trans_description: "Procurement / Register",
        asset_tag: found.id,
        trans_date: found.purchase_date,
        asset_description: found.asset_description,
        serial_number: found.serial_number,
        first_name: null,
        last_name: null,
        code: found.location || "10.04",
        purchase_date: found.purchase_date,
        description: "IT - Laptops",
        note_text: `Registered equipment in inventory. Department: ${found.department_code || 'N/A'}`,
        updated_by: "Asset Management"
      }
    ];

    if (found.is_checked_out === 'T' && found.employee_name?.trim()) {
      const parts = found.employee_name.trim().split(/\s+/);
      generated.push({
        trans_description: "Check-out to Custodian",
        asset_tag: found.id,
        trans_date: new Date(new Date(found.purchase_date).getTime() + 14 * 86400000).toISOString(),
        asset_description: found.asset_description,
        serial_number: found.serial_number,
        first_name: parts[0] || "",
        last_name: parts.slice(1).join(' ') || "",
        code: found.location,
        purchase_date: found.purchase_date,
        description: "IT - Laptops",
        note_text: `Assigned to ${found.employee_name} (${found.department_code || 'Office'}).`,
        updated_by: "IT Helpdesk"
      });
    }

    return NextResponse.json(generated);
  }

  // 3. Fallback to mock data if id exists
  if (mockAssetTransactions[id]) {
    return NextResponse.json(mockAssetTransactions[id]);
  }

  return NextResponse.json([]);
}
