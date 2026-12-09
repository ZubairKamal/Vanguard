import { BadRequestException } from '@nestjs/common';

/** Shared constants for the sales pipeline module (objects/operations ids). */

export const OBJ = {
  quotations: 310,
  quotationItems: 320,
  salesOrders: 400,
  jobCards: 540,
  printJobs: 590,
  challans: 360,
  challanItems: 370,
  invoices: 390,
  invoiceItems: 420,
} as const;

export const OP = {
  add: 2,
  edit: 3,
  approve: 7,
  post: 11,
} as const;

export interface DocLineInput {
  item_id: number;
  quantity: number;
  rate: number | string;
  description?: string | null;
}

export function isPositiveInt(v: unknown): v is number {
  return typeof v === 'number' && Number.isInteger(v) && v > 0;
}

/** quantity must be a positive integer; rate a positive decimal. */
export function validateLines(lines: DocLineInput[] | undefined, label: string): void {
  if (lines === undefined) return;
  if (!Array.isArray(lines) || lines.length === 0) {
    throw new BadRequestException(`${label}: at least one line is required`);
  }
  for (const l of lines) {
    if (!isPositiveInt(l.item_id)) {
      throw new BadRequestException(`${label}: item_id must be a positive integer`);
    }
    if (!isPositiveInt(l.quantity)) {
      throw new BadRequestException(`${label}: quantity must be a positive integer`);
    }
    const rate = Number(l.rate);
    if (!Number.isFinite(rate) || rate <= 0) {
      throw new BadRequestException(`${label}: rate must be a positive number`);
    }
  }
}
