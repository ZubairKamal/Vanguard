import { BadRequestException } from '@nestjs/common';
import { describe, expect, it } from 'vitest';

import { parsePagination } from './pagination';

describe('parsePagination', () => {
  it('defaults to page 1 / 20 per page', () => {
    expect(parsePagination({})).toEqual({ page: 1, pageSize: 20, offset: 0 });
  });

  it('computes offset from page and pageSize', () => {
    expect(parsePagination({ page: '3', pageSize: '10' })).toEqual({
      page: 3,
      pageSize: 10,
      offset: 20,
    });
  });

  it('trims and forwards the search text', () => {
    expect(parsePagination({ q: '  acme  ' })).toMatchObject({ q: 'acme' });
    expect(parsePagination({ q: '   ' })).not.toHaveProperty('q');
  });

  it.each(['0', '-1', '1.5', 'abc'])(
    'rejects invalid page %s',
    (page) => {
      expect(() => parsePagination({ page })).toThrow(BadRequestException);
    },
  );

  it.each(['0', '201', 'abc'])(
    'rejects invalid pageSize %s',
    (pageSize) => {
      expect(() => parsePagination({ pageSize })).toThrow(BadRequestException);
    },
  );
});
