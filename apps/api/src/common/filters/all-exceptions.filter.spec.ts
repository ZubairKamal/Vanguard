import { ForbiddenException, HttpStatus } from '@nestjs/common';
import { describe, expect, it, vi } from 'vitest';

import { AllExceptionsFilter } from './all-exceptions.filter';

function host() {
  const res = {
    status: vi.fn().mockReturnThis(),
    json: vi.fn().mockReturnThis(),
  };
  return {
    res,
    host: {
      switchToHttp: () => ({ getResponse: () => res }),
    } as never,
  };
}

describe('AllExceptionsFilter', () => {
  it('passes through HttpException status and message', () => {
    const filter = new AllExceptionsFilter();
    const { res, host: h } = host();
    filter.catch(new ForbiddenException('Insufficient permissions'), h);
    expect(res.status).toHaveBeenCalledWith(403);
    expect(res.json).toHaveBeenCalledWith({
      statusCode: 403,
      message: 'Insufficient permissions',
    });
  });

  it('maps unknown errors to a generic 500 without leaking details', () => {
    const filter = new AllExceptionsFilter();
    const { res, host: h } = host();
    filter.catch(new Error('relation "users" does not exist at line 42'), h);
    expect(res.status).toHaveBeenCalledWith(HttpStatus.INTERNAL_SERVER_ERROR);
    expect(res.json).toHaveBeenCalledWith({
      statusCode: 500,
      message: 'Internal server error',
    });
    const body = (res.json as ReturnType<typeof vi.fn>).mock.calls[0]?.[0] as {
      message: string;
    };
    expect(body.message).not.toContain('relation');
  });

  it('handles non-Error throwables safely', () => {
    const filter = new AllExceptionsFilter();
    const { res, host: h } = host();
    filter.catch('string failure', h);
    expect(res.status).toHaveBeenCalledWith(500);
  });
});
