import { createHmac } from 'node:crypto';
import type { Pool } from 'pg';
import { VerificationError } from '../verification/service.ts';

// A shared bucket is intentionally conservative. Never trust forwarded IPs
// supplied by the browser. Counters commit even when the subsequent lookup fails.
export async function registrationLookupLimit(pool: Pool, secret: string, scope: string): Promise<void> {
  const key = createHmac('sha256', secret).update(`registration-lookup:${scope}`).digest();
  const result = await pool.query<{ hits: number }>(`INSERT INTO verification_rate_limits(key_hash,hits) VALUES($1,1)
    ON CONFLICT(key_hash) DO UPDATE SET
    hits=CASE WHEN verification_rate_limits.window_start<=clock_timestamp()-interval '1 minute'
      THEN 1 ELSE least(verification_rate_limits.hits+1,121) END,
    window_start=CASE WHEN verification_rate_limits.window_start<=clock_timestamp()-interval '1 minute'
      THEN clock_timestamp() ELSE verification_rate_limits.window_start END,
    last_hit_at=clock_timestamp() RETURNING hits`, [key]);
  if (result.rows[0].hits > 120) throw new VerificationError('RATE_LIMITED');
}
