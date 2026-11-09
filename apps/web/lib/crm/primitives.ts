import { createHash } from 'node:crypto';
import { normalizeContact } from '../verification/service.ts';

export class CrmError extends Error {
  readonly code: 'INVALID_INPUT' | 'NOT_FOUND' | 'CONFLICT' | 'UNAVAILABLE';
  constructor(code: CrmError['code']) { super(code); this.code = code; }
}
export function shape(value: Record<string, unknown>, keys: string[]) {
  if (Object.keys(value).sort().join(',') !== [...keys].sort().join(',')) throw new CrmError('INVALID_INPUT');
}
export function text(value: unknown, max: number, required = true): string {
  if (typeof value !== 'string' || Buffer.byteLength(value) > max || value.includes('\0') || required && !value.trim()) throw new CrmError('INVALID_INPUT');
  return value.trim();
}
export function email(value: unknown): string {
  try { return normalizeContact('email', text(value, 254)); } catch { throw new CrmError('INVALID_INPUT'); }
}
export function positiveVersion(value: unknown): number {
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < 1) throw new CrmError('INVALID_INPUT');
  return value;
}
function canonical(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(canonical);
  if (value && typeof value === 'object') return Object.fromEntries(Object.keys(value).sort().map(key => [key, canonical((value as Record<string, unknown>)[key])]));
  return value;
}
export function requestHash(value: unknown): Buffer { return createHash('sha256').update(JSON.stringify(canonical(value))).digest(); }
