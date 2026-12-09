import {
  BadRequestException,
  ConflictException,
  NotFoundException,
} from '@nestjs/common';

/**
 * Maps errors raised by the ported PL/pgSQL procedures (errcodes VGRxx)
 * and pg constraint violations to safe HTTP exceptions. Messages raised by
 * our own functions are client-safe; anything else propagates to the
 * global filter which returns a generic 500.
 */
export function mapDbError(err: unknown): never {
  const e = err as { code?: string; message?: string };
  const msg = e?.message ?? '';
  const code = e?.code ?? '';

  if (code === 'VGR02') {
    throw new BadRequestException(msg || 'Invalid accounting data');
  }
  if (code === 'VGR03') {
    throw new NotFoundException(msg || 'Referenced record not found');
  }
  if (code === 'VGR04') {
    throw new ConflictException('The accounting period for this date is closed');
  }
  if (code === 'VGR05') {
    throw new ConflictException('Invalid document status transition');
  }
  if (code === 'VGR06') {
    throw new ConflictException('Document has payments — reverse the payments first');
  }
  if (code === '23505') {
    throw new ConflictException('Duplicate record');
  }
  throw err;
}
