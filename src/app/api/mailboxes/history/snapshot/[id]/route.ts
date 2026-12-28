import { NextRequest, NextResponse } from 'next/server';
import { deleteArchivedSnapshotById, readArchivedReportById } from '@/lib/apamaHistory';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

function escapeCsvCell(val: string | number | null | undefined): string {
  const s = String(val ?? '');
  if (/[",\r\n]/.test(s)) {
    return `"${s.replace(/"/g, '""')}"`;
  }
  return s;
}

export async function GET(
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await context.params;
    const report = readArchivedReportById(id);
    if (!report) {
      return NextResponse.json(
        { error: 'Archived full report not found for this snapshot.' },
        { status: 404 }
      );
    }

    const format = request.nextUrl.searchParams.get('format');
    if (format === 'csv') {
      const headers = [
        'No',
        'Full Name',
        'Email Address',
        'License',
        'Title',
        'Duty Station',
        'Manager',
        'Status in AD',
        'AD Expiry Date',
        'Index No',
        'Empl. Type in Quantum',
        'Empl. Status in Quantum',
        'End of Contract in Quantum',
        'Updated By',
      ];
      const rows = report.records.map((r) =>
        [
          r.no,
          r.fullName,
          r.mail,
          r.license,
          r.title,
          r.dutyStation,
          r.manager,
          r.adStatus,
          r.adExpiryDate,
          r.indexNo,
          r.empType,
          r.quantumStatus,
          r.contractEndDate,
          r.updatedBy,
        ]
          .map(escapeCsvCell)
          .join(',')
      );
      const csv = '\uFEFF' + [headers.join(','), ...rows].join('\r\n');
      const fileName = `APAMA_LiveAccounts_${report.dateKey}_${report.id}.csv`;
      return new NextResponse(csv, {
        status: 200,
        headers: {
          'Content-Type': 'text/csv; charset=utf-8',
          'Content-Disposition': `attachment; filename="${fileName}"`,
        },
      });
    }

    return NextResponse.json(report);
  } catch (err) {
    const message =
      err instanceof Error ? err.message : 'Failed to load archived APAMA report.';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

export async function DELETE(
  _request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await context.params;
    const result = deleteArchivedSnapshotById(id);
    if (!result.deleted) {
      return NextResponse.json(
        { error: 'Saved report not found in storage.' },
        { status: 404 }
      );
    }
    return NextResponse.json({ ok: true, deletedId: id });
  } catch (err) {
    const message =
      err instanceof Error ? err.message : 'Failed to delete saved report from storage.';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
