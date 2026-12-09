/**
 * Decimal-safe money helpers. numeric(19,4) values arrive as strings;
 * comparisons go through micro-units (BigInt) — never float math.
 */

/** Parse a decimal string/number into micro units (1e-6). Throws on bad input. */
export function toMicros(value: string | number): bigint {
  const s = String(value).trim();
  if (!/^-?\d+(\.\d+)?$/.test(s)) {
    throw new Error(`invalid decimal: ${s}`);
  }
  const neg = s.startsWith('-');
  const parts = (neg ? s.slice(1) : s).split('.');
  const intPart = parts[0] ?? '0';
  const frac = `${parts[1] ?? ''}000000`.slice(0, 6);
  const micros = BigInt(intPart) * 1_000_000n + BigInt(frac);
  return neg ? -micros : micros;
}

export function decimalEquals(a: string | number, b: string | number): boolean {
  return toMicros(a) === toMicros(b);
}

export function isPositiveDecimal(value: string | number): boolean {
  try {
    return toMicros(value) > 0n;
  } catch {
    return false;
  }
}

/** Normalize a money input to a plain decimal string for the DB. */
export function normalizeDecimal(value: string | number): string {
  return String(value).trim();
}
