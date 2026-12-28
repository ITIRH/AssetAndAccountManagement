import { NextRequest, NextResponse } from 'next/server';
import { getLiveCombinedData, getLiveEmployees, getLiveComputers } from '@/lib/liveBackend';
import { mockCombinedEmployeeData } from '@/lib/mockData';
import { EmployeeCombinedData } from '@/lib/types';


export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ ids: string }> }
) {
  const { ids } = await params;

  // 1. Fetch from live backend
  const liveCombined = await getLiveCombinedData(ids);
  if (liveCombined.length > 0) {
    return NextResponse.json(liveCombined);
  }

  // 2. Check if ids match employees in live employee list
  const idsArray = ids.split(',').map(s => s.trim()).filter(Boolean);
  const [employees, computers] = await Promise.all([
    getLiveEmployees(),
    getLiveComputers()
  ]);

  const returnData: EmployeeCombinedData[] = [];

  for (const empId of idsArray) {
    if (mockCombinedEmployeeData[empId]) {
      const mockEmp = mockCombinedEmployeeData[empId];
      returnData.push({
        ...mockEmp,
        possession: mockEmp.possession.map(p => {
          const matched = computers.find(c => c.id === p.asset_tag || c.serial_number === p.serial_number);
          return {
            ...p,
            department: p.department || matched?.department_code?.trim() || null
          };
        }),
        transactions: mockEmp.transactions.map(t => {
          const matched = computers.find(c => c.id === t.asset_tag || c.serial_number === t.serial_number);
          return {
            ...t,
            department: t.department || matched?.department_code?.trim() || null
          };
        })
      });
    } else {
      const empEntry = employees.find(e => e.endsWith(`,${empId}`) || e.toLowerCase().includes(empId.toLowerCase()));
      const empName = empEntry ? empEntry.split(',')[0].trim() : `Staff Member (${empId})`;

      const assigned = computers.filter(c => c.employee_name && c.employee_name.toLowerCase().includes(empName.toLowerCase()));

      returnData.push({
        employee_id: empId,
        employee_name: empName,
        possession: assigned.map(a => ({
          employee_name: empName,
          asset_tag: a.id,
          item_number: a.asset_description,
          cadescription: "IT - Laptops",
          serial_number: a.serial_number,
          location: a.location || undefined,
          department: a.department_code?.trim() || null
        })),
        transactions: assigned.map(a => ({
          name: empName,
          asset_tag: a.id,
          asset_description: a.asset_description,
          department: a.department_code?.trim() || null,
          checkin: new Date(a.purchase_date).toLocaleDateString(),
          checkout: new Date(Date.now() - 30 * 86400000).toLocaleDateString(),
          serial_number: a.serial_number
        }))
      });
    }
  }

  return NextResponse.json(returnData);
}
