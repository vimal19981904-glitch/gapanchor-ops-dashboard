import { NextResponse } from 'next/server';
import { cookies } from 'next/headers';
import ExcelJS from 'exceljs';
import {
  canAccessReportModule,
  executeReportQuery,
  SessionUser,
} from '@/lib/reports/query-engine';
import { getReportModuleConfig } from '@/lib/reports/registry';
import { ReportModuleId, ReportQueryPayload } from '@/lib/reports/types';

export const dynamic = 'force-dynamic';

function getSessionUser(): SessionUser | null {
  const cookieStore = cookies();
  const sessionCookie = cookieStore.get('gapanchor_session');
  if (!sessionCookie?.value) return null;
  try {
    return JSON.parse(sessionCookie.value);
  } catch {
    return null;
  }
}

interface ExportModuleSpec {
  moduleId: ReportModuleId;
  selectedColumns?: string[];
  filters?: Partial<ReportQueryPayload>;
}

export async function POST(req: Request) {
  try {
    const user = getSessionUser();
    if (!user) {
      return NextResponse.json({ success: false, error: 'Authentication required' }, { status: 401 });
    }

    const body = await req.json().catch(() => ({}));
    const modules: ExportModuleSpec[] = Array.isArray(body?.modules) ? body.modules : [];
    const previewOnly = Boolean(body?.previewOnly);

    if (modules.length === 0) {
      return NextResponse.json(
        { success: false, error: 'Select at least one report module to export' },
        { status: 400 }
      );
    }

    for (const spec of modules) {
      if (!canAccessReportModule(user, spec.moduleId)) {
        return NextResponse.json(
          { success: false, error: `Access denied for module: ${spec.moduleId}` },
          { status: 403 }
        );
      }
    }

    if (previewOnly) {
      const preview = [];
      for (const spec of modules) {
        const cfg = getReportModuleConfig(spec.moduleId);
        const res = await executeReportQuery(
          { ...(spec.filters || {}), moduleId: spec.moduleId },
          user,
          { exportAll: true }
        );
        const colCount =
          spec.selectedColumns && spec.selectedColumns.length > 0
            ? spec.selectedColumns.length
            : cfg.columns.filter((c) => c.defaultVisible).length;
        preview.push({
          moduleId: spec.moduleId,
          title: cfg.title,
          worksheetName: cfg.worksheetName,
          rowCount: res.totalCount,
          columnCount: colCount,
        });
      }
      return NextResponse.json({ success: true, preview });
    }

    const workbook = new ExcelJS.Workbook();
    workbook.creator = 'GapAnchor CRM Reports';
    workbook.created = new Date();

    const usedSheetNames = new Set<string>();

    for (const spec of modules) {
      const cfg = getReportModuleConfig(spec.moduleId);
      const res = await executeReportQuery(
        { ...(spec.filters || {}), moduleId: spec.moduleId },
        user,
        { exportAll: true }
      );

      let sheetName = cfg.worksheetName.slice(0, 31);
      if (usedSheetNames.has(sheetName)) {
        sheetName = `${sheetName.slice(0, 27)}-${usedSheetNames.size + 1}`;
      }
      usedSheetNames.add(sheetName);

      const selectedSet =
        spec.selectedColumns && spec.selectedColumns.length > 0
          ? new Set(spec.selectedColumns)
          : new Set(cfg.columns.filter((c) => c.defaultVisible).map((c) => c.key));

      const exportCols = cfg.columns.filter((c) => selectedSet.has(c.key));
      const worksheet = workbook.addWorksheet(sheetName, {
        views: [{ state: 'frozen', ySplit: 1 }],
      });

      worksheet.columns = exportCols.map((col) => ({
        header: col.label,
        key: col.key,
        width: Math.max(col.label.length + 6, col.type === 'text' ? 24 : 16),
      }));

      // Style header row
      const headerRow = worksheet.getRow(1);
      headerRow.font = { bold: true, color: { argb: 'FFFFFFFF' }, size: 11 };
      headerRow.fill = {
        type: 'pattern',
        pattern: 'solid',
        fgColor: { argb: 'FF4F46E5' },
      };
      headerRow.alignment = { vertical: 'middle', horizontal: 'left' };
      headerRow.height = 24;

      for (const rowData of res.rows) {
        const formattedRow: Record<string, any> = {};
        for (const col of exportCols) {
          const val = rowData[col.key];
          if (col.type === 'date' && val) {
            const parsed = new Date(val);
            formattedRow[col.key] = Number.isNaN(parsed.getTime()) ? String(val) : parsed;
          } else if ((col.type === 'number' || col.type === 'currency') && val !== null && val !== undefined && val !== '') {
            const num = Number(val);
            formattedRow[col.key] = Number.isNaN(num) ? val : num;
          } else {
            formattedRow[col.key] = val ?? '';
          }
        }
        const addedRow = worksheet.addRow(formattedRow);
        exportCols.forEach((col, colIdx) => {
          const cell = addedRow.getCell(colIdx + 1);
          if (col.type === 'date' && cell.value instanceof Date) {
            cell.numFmt = 'yyyy-mm-dd hh:mm';
          } else if (col.type === 'currency' && typeof cell.value === 'number') {
            cell.numFmt = '₹#,##0';
          } else if (col.type === 'number' && typeof cell.value === 'number') {
            cell.numFmt = '#,##0';
          }
        });
      }

      if (exportCols.length > 0) {
        worksheet.autoFilter = {
          from: { row: 1, column: 1 },
          to: { row: Math.max(1, res.rows.length + 1), column: exportCols.length },
        };
      }
    }

    const buffer = await workbook.xlsx.writeBuffer();
    const dateSlug = new Date().toISOString().slice(0, 10);
    const filename =
      modules.length === 1
        ? `GapAnchor-${getReportModuleConfig(modules[0].moduleId).worksheetName.replace(/\s+/g, '-')}-${dateSlug}.xlsx`
        : `GapAnchor-Combined-Reports-${dateSlug}.xlsx`;

    return new NextResponse(buffer as ArrayBuffer, {
      status: 200,
      headers: {
        'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        'Content-Disposition': `attachment; filename="${filename}"`,
      },
    });
  } catch (err: any) {
    console.error('[API /api/reports/export POST]', err);
    return NextResponse.json(
      { success: false, error: err?.message || 'Excel export failed' },
      { status: 500 }
    );
  }
}
