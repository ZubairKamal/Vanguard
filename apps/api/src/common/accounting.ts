// Accounting document workflow shared by vouchers, journal entries and
// special journals. Status ids mirror the seeded statuses table:
// 10 Entered(Draft), 20 Approved, 90 Posted, 70 Reversed, 40 Discarded.

export const DOC_STATUS = {
  DRAFT: 10,
  APPROVED: 20,
  POSTED: 90,
  REVERSED: 70,
  DISCARDED: 40,
} as const;

export type DocStatus = (typeof DOC_STATUS)[keyof typeof DOC_STATUS];

/** TRANS voucher_type_id values (legacy INVTCODE 1-4). */
export const VOUCHER_TYPES = {
  CASH_PAYMENT: 1,
  CASH_RECEIPT: 2,
  BANK_PAYMENT: 3,
  BANK_RECEIPT: 4,
} as const;

/** journal_entries.voucher_type_id leg direction (legacy GJRNL INVTCODE). */
export const JOURNAL_LEG = {
  DEBIT: 11,
  CREDIT: 12,
} as const;

/** special_journals.voucher_type_id (legacy SPJNL INVTCODE 11/12). */
export const SPECIAL_JOURNAL_TYPES = {
  PAYABLE: 11,
  RECEIVABLE: 12,
} as const;

/** Allowed status transitions per document kind. */
export const TRANSITIONS: Record<string, Record<number, number>> = {
  approve: { [DOC_STATUS.DRAFT]: DOC_STATUS.APPROVED },
  post: { [DOC_STATUS.APPROVED]: DOC_STATUS.POSTED },
  reverse: { [DOC_STATUS.POSTED]: DOC_STATUS.REVERSED },
  discard: { [DOC_STATUS.DRAFT]: DOC_STATUS.DISCARDED },
};

export function canTransition(action: keyof typeof TRANSITIONS, from: number | null): number | null {
  return TRANSITIONS[action]?.[from ?? -1] ?? null;
}
