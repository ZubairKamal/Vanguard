import { Injectable } from '@nestjs/common';
import ExcelJS from 'exceljs';
import type { ReportResult } from './reports.types';

@Injectable()
export class ExcelService {
  async render(result: ReportResult, companyName: string): Promise<Buffer> {
    const wb = new ExcelJS.Workbook();
    const ws = wb.addWorksheet(result.title.slice(0, 31));
    ws.columns = result.columns.map((c) => ({
      header: c.label,
      key: c.key,
      width: Math.max(12, c.label.length + 4),
    }));
    ws.getRow(1).font = { bold: true };
    ws.addRows(result.rows.map((r) => result.columns.map((c) => r[c.key] ?? '')));
    if (result.totals) {
      const t = ws.addRow(['Total', ...result.columns.slice(1).map(() => '')]);
      result.columns.forEach((c, i) => {
        const v = result.totals![c.key];
        if (v != null && i > 0) ws.getCell(t.number, i + 1).value = String(v);
      });
      t.font = { bold: true };
    }
    ws.addRow([]);
    ws.addRow([`${companyName} — ${result.subtitle}`]);
    ws.addRow([`Generated ${new Date().toISOString().slice(0, 16).replace('T', ' ')}`]);
    const buf = await wb.xlsx.writeBuffer();
    return Buffer.from(buf as ArrayBuffer);
  }
}
