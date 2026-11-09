import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import type { PoolClient } from 'pg';

// Operator invokes inside a backed-up migration transaction. No production
// connection string or automatic network download is embedded in this module.
export async function importRegions(db: Pick<PoolClient, 'query'>, directory: string): Promise<number> {
  const text = await readFile(`${directory}/regions.json`, 'utf8');
  const source = JSON.parse(await readFile(`${directory}/sources.json`, 'utf8')) as {sha256:string;coverage:{villages:number}};
  if (createHash('sha256').update(text).digest('hex') !== source.sha256) throw new Error('Region snapshot checksum mismatch');
  const rows = JSON.parse(text) as unknown[][];
  if (rows.length !== source.coverage.villages) throw new Error('Region snapshot coverage mismatch');
  // Serialize imports. Never overwrite official identifiers used by old orders.
  await db.query("SELECT pg_advisory_xact_lock(hashtextextended('indonesia-address-import',0))");
  if ((await db.query('SELECT 1 FROM indonesia_address_regions WHERE source_sha256<>$1 LIMIT 1',[source.sha256])).rowCount) {
    throw new Error('Region source update requires an explicit migration');
  }
  for (let offset=0;offset<rows.length;offset+=500) {
    const batch=rows.slice(offset,offset+500).map(row=>({code:row[0],village:row[1],district_code:row[2],district:row[3],regency_code:row[4],regency:row[5],province_code:row[6],province:row[7],postal_codes:row[8]}));
    await db.query(`INSERT INTO indonesia_address_regions(code,village,district_code,district,regency_code,regency,province_code,province,postal_codes,source_sha256)
      SELECT code,village,district_code,district,regency_code,regency,province_code,province,postal_codes,$2
      FROM jsonb_to_recordset($1::jsonb) AS r(code text,village text,district_code text,district text,regency_code text,regency text,province_code text,province text,postal_codes text[])
      ON CONFLICT(code) DO NOTHING`,[JSON.stringify(batch),source.sha256]);
  }
  await db.query('ANALYZE indonesia_address_regions');
  return rows.length;
}
