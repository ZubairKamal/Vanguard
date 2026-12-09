import { BadRequestException } from '@nestjs/common';

/** Paginated list envelope returned by all master-data list endpoints. */
export interface Paginated<T> {
  data: T[];
  total: number;
  page: number;
  pageSize: number;
}

export interface PaginationParams {
  page: number;
  pageSize: number;
  offset: number;
  /** Optional case-insensitive search text. */
  q?: string;
}

const DEFAULT_PAGE_SIZE = 20;
const MAX_PAGE_SIZE = 200;

/**
 * Parses ?page=&pageSize=&q= query params. Invalid values are rejected with
 * 400 rather than silently coerced so clients get deterministic paging.
 */
export function parsePagination(query: {
  page?: string | undefined;
  pageSize?: string | undefined;
  q?: string | undefined;
}): PaginationParams {
  const page = query.page === undefined ? 1 : Number(query.page);
  const pageSize =
    query.pageSize === undefined ? DEFAULT_PAGE_SIZE : Number(query.pageSize);

  if (!Number.isInteger(page) || page < 1) {
    throw new BadRequestException('page must be a positive integer');
  }
  if (!Number.isInteger(pageSize) || pageSize < 1 || pageSize > MAX_PAGE_SIZE) {
    throw new BadRequestException(`pageSize must be between 1 and ${MAX_PAGE_SIZE}`);
  }

  const q = query.q?.trim();
  return {
    page,
    pageSize,
    offset: (page - 1) * pageSize,
    ...(q ? { q } : {}),
  };
}
