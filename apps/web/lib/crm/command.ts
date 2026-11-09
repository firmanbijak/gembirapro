import type { PoolClient } from 'pg';
import { CrmError, requestHash } from './primitives.ts';

export async function crmCommand(db: PoolClient, owner: string, value: Record<string, unknown>, mutate: () => Promise<{ id: string }>) {
  const key = value.idempotencyKey;
  if (typeof key !== 'string' || !/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(key)) throw new CrmError('INVALID_INPUT');
  const hash = requestHash(value);
  await db.query('SELECT pg_advisory_xact_lock(hashtextextended($1,0))', [`crm:${owner}:${key}`]);
  const prior = (await db.query<{ request_hash: Buffer; result: { id: string } }>(
    'SELECT request_hash,result FROM crm_requests WHERE owner_member_id=$1 AND idempotency_key=$2', [owner, key])).rows[0];
  if (prior) {
    if (!prior.request_hash.equals(hash)) throw new CrmError('CONFLICT');
    return { ...prior.result, replayed: true };
  }
  const result = await mutate();
  await db.query('INSERT INTO crm_requests(owner_member_id,idempotency_key,request_hash,result) VALUES($1,$2,$3,$4)', [owner, key, hash, JSON.stringify(result)]);
  return { ...result, replayed: false };
}
