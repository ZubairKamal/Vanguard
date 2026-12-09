import { readFileSync } from 'node:fs';
import path from 'node:path';

import type { MigrationSpec, SpecTable } from './types';

let cached: MigrationSpec | null = null;

/** Loads the frozen migration spec (works from src/ and dist/ layouts). */
export function loadSpec(): MigrationSpec {
  if (cached) return cached;
  // src/legacy-migration -> ../../scripts ; dist/legacy-migration -> ../../scripts
  const file = path.resolve(__dirname, '../../scripts/legacy-migration-spec.json');
  cached = JSON.parse(readFileSync(file, 'utf8')) as MigrationSpec;
  return cached;
}

export function specTable(spec: MigrationSpec, name: string): SpecTable {
  const t = spec.tables[name];
  if (!t) throw new Error(`table ${name} missing from migration spec`);
  return t;
}
