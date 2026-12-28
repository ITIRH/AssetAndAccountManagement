import { NextRequest, NextResponse } from 'next/server';
import fs from 'fs/promises';
import { resolveSafeManualFilePath } from '@/lib/manualIndexer';
import { ManualFileExt } from '@/lib/manualTypes';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const MIME_MAP: Record<ManualFileExt, string> = {
  '.pdf': 'application/pdf',
  '.docx': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  '.xlsx': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  '.xlsm': 'application/vnd.ms-excel.sheet.macroEnabled.12',
  '.pptx': 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  '.txt': 'text/plain; charset=utf-8',
  '.md': 'text/markdown; charset=utf-8',
};

export async function GET(request: NextRequest) {
  try {
    const { searchParams } = new URL(request.url);
    const relPath = searchParams.get('path') || '';
    const forceDownload = searchParams.get('download') === '1';

    const resolved = resolveSafeManualFilePath(relPath);
    if (!resolved) {
      return NextResponse.json({ error: 'Invalid or disallowed manual file path.' }, { status: 400 });
    }

    const buffer = await fs.readFile(resolved.fullPath);
    const mime = MIME_MAP[resolved.ext] || 'application/octet-stream';
    const isInline = !forceDownload && (resolved.ext === '.pdf' || resolved.ext === '.txt' || resolved.ext === '.md');
    const safeAsciiName = resolved.fileName.replace(/[^\x20-\x7E]/g, '_').replace(/"/g, '');
    const encodedUtf8Name = encodeURIComponent(resolved.fileName);

    return new NextResponse(new Uint8Array(buffer), {
      status: 200,
      headers: {
        'Content-Type': mime,
        'Content-Disposition': `${isInline ? 'inline' : 'attachment'}; filename="${safeAsciiName}"; filename*=UTF-8''${encodedUtf8Name}`,
        'Cache-Control': 'no-store',
      },
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Could not read manual file.';
    return NextResponse.json({ error: message }, { status: 404 });
  }
}
