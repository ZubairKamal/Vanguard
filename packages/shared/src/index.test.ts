import { describe, expect, it } from 'vitest';

import type { HealthStatus } from './index';

describe('shared types', () => {
  it('HealthStatus shape', () => {
    const h: HealthStatus = { status: 'ok', timestamp: new Date().toISOString(), uptime: 1 };
    expect(h.status).toBe('ok');
  });
});
