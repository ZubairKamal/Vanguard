import { Injectable, OnModuleDestroy } from '@nestjs/common';
import { launch, type Browser } from 'puppeteer-core';
import type { ReportResult } from './reports.types';

function escapeHtml(s: unknown): string {
  return String(s ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function cell(v: unknown): string {
  if (v == null) return '';
  if (v instanceof Date) return v.toISOString().slice(0, 10);
  return escapeHtml(v);
}

export function renderReportHtml(result: ReportResult, companyName: string): string {
  const cols = result.columns;
  const head = cols.map((c) => `<th class="${c.align === 'right' ? 'r' : ''}">${escapeHtml(c.label)}</th>`).join('');
  const body = result.rows
    .map(
      (r) =>
        `<tr>${cols
          .map((c) => `<td class="${c.align === 'right' ? 'r' : ''}">${cell(r[c.key])}</td>`)
          .join('')}</tr>`,
    )
    .join('');
  const totals = result.totals
    ? `<tr class="totals">${cols
        .map((c, i) =>
          i === 0
            ? `<td class="r"><b>Total</b></td>`
            : `<td class="r">${cell(result.totals![c.key])}</td>`,
        )
        .join('')}</tr>`
    : '';
  return `<!doctype html><html><head><meta charset="utf-8"><style>
    body{font-family:Arial,Helvetica,sans-serif;font-size:11px;color:#111;margin:24px}
    h1{font-size:16px;margin:0 0 2px}
    .meta{color:#555;margin-bottom:12px;font-size:10px}
    table{border-collapse:collapse;width:100%}
    th,td{border:1px solid #bbb;padding:3px 6px;text-align:left;vertical-align:top}
    th{background:#eee}
    td.r,th.r{text-align:right}
    tr.totals td{background:#f4f4f4;font-weight:bold}
    @media print{body{margin:12mm}}
  </style></head><body>
    <h1>${escapeHtml(result.title)}</h1>
    <div class="meta">${escapeHtml(companyName)} &nbsp;|&nbsp; ${escapeHtml(result.subtitle)} &nbsp;|&nbsp; Generated ${new Date().toISOString().slice(0, 16).replace('T', ' ')}</div>
    <table><thead><tr>${head}</tr></thead><tbody>${body}${totals}</tbody></table>
  </body></html>`;
}

@Injectable()
export class PdfService implements OnModuleDestroy {
  private browser: Browser | null = null;

  private async getBrowser(): Promise<Browser> {
    if (this.browser && this.browser.connected) return this.browser;
    const executablePath =
      process.env.PUPPETEER_EXECUTABLE_PATH ??
      'C:/Program Files/Google/Chrome/Application/chrome.exe';
    const browser = await launch({
      executablePath,
      headless: true,
      args: ['--no-sandbox', '--disable-gpu', '--disable-dev-shm-usage'],
    });
    this.browser = browser;
    return browser;
  }

  async renderPdf(result: ReportResult, companyName: string): Promise<Buffer> {
    const browser = await this.getBrowser();
    const page = await browser.newPage();
    try {
      await page.setContent(renderReportHtml(result, companyName), { waitUntil: 'load' });
      const pdf = await page.pdf({ format: 'A4', landscape: true, printBackground: true });
      return Buffer.from(pdf);
    } finally {
      await page.close();
    }
  }

  async onModuleDestroy(): Promise<void> {
    await this.browser?.close().catch(() => undefined);
    this.browser = null;
  }
}
