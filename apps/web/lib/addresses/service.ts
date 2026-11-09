import type { Pool, PoolClient } from 'pg';

export type AddressDetails = Readonly<{
  street: string; houseNumber: string; rt: string; rw: string;
  village: string; district: string; regency: string; province: string; postalCode: string;
  regionCode: string | null; districtCode: string | null; regencyCode: string | null; provinceCode: string | null;
}>;
export type RegionChoice = Pick<AddressDetails, 'regionCode' | 'village' | 'districtCode' | 'district' | 'regencyCode' | 'regency' | 'provinceCode' | 'province'> & { postalCodes: string[] };
export class AddressError extends Error {
  constructor() { super('INVALID_ADDRESS'); }
}
const keys = ['street','houseNumber','rt','rw','village','district','regency','province','postalCode','regionCode','districtCode','regencyCode','provinceCode'];
export function validateAddressDetails(value: unknown): AddressDetails {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new AddressError();
  const fields = value as Record<string, unknown>;
  if (Object.keys(fields).sort().join(',') !== [...keys].sort().join(',')) throw new AddressError();
  const result: Record<string, string | null> = {};
  for (const key of keys) {
    const field = fields[key];
    if (key.endsWith('Code') && key !== 'postalCode') {
      if (field !== null && typeof field !== 'string') throw new AddressError();
      result[key] = field as string | null;
    } else {
      if (typeof field !== 'string' || field.includes('\0') || field.length > (key === 'street' ? 1000 : 200)) throw new AddressError();
      result[key] = field.trim();
    }
  }
  if (!['street','village','district','regency','province'].every(k => result[k])
    || !/^[1-9][0-9]{4}$/.test(result.postalCode!)
    || !['rt','rw'].every(k => /^(?:[0-9]{1,3})?$/.test(result[k]!))) throw new AddressError();
  if (result.regionCode === null) {
    if (['districtCode','regencyCode','provinceCode'].some(k => result[k] !== null)) throw new AddressError();
  } else if (!/^\d{2}\.\d{2}\.\d{2}\.\d{4}$/.test(result.regionCode!)
    || result.districtCode !== result.regionCode!.slice(0,8)
    || result.regencyCode !== result.regionCode!.slice(0,5)
    || result.provinceCode !== result.regionCode!.slice(0,2)) throw new AddressError();
  return Object.freeze(result) as AddressDetails;
}

export function formatAddress(details: AddressDetails): string {
  return [details.street, details.houseNumber && `No. ${details.houseNumber}`,
    (details.rt || details.rw) && `RT ${details.rt || '-'} / RW ${details.rw || '-'}`,
    details.village, details.district, details.regency, details.province, details.postalCode].filter(Boolean).join(', ');
}

export async function assertAddressHierarchy(db: Pick<PoolClient, 'query'>, details: AddressDetails): Promise<void> {
  if (details.regionCode === null) return; // Explicit manual fallback, never invent official codes.
  const row = (await db.query<RegionChoice>(`SELECT code AS "regionCode",village,district_code AS "districtCode",district,
    regency_code AS "regencyCode",regency,province_code AS "provinceCode",province,postal_codes AS "postalCodes"
    FROM indonesia_address_regions WHERE code=$1`, [details.regionCode])).rows[0];
  if (!row || !['village','district','regency','province','districtCode','regencyCode','provinceCode'].every(
    key => details[key as keyof AddressDetails] === row[key as keyof RegionChoice])
    || (row.postalCodes.length > 0 && !row.postalCodes.includes(details.postalCode))) throw new AddressError();
}

export async function lookupRegions(db: Pick<Pool, 'query'>, query: unknown): Promise<RegionChoice[]> {
  if (typeof query !== 'string' || query.trim().length < 3 || query.length > 100) throw new AddressError();
  const value = query.trim();
  const postal = /^[1-9][0-9]{4}$/.test(value);
  const words = value.toLocaleLowerCase('id-ID').match(/[\p{L}\p{N}]+/gu)?.slice(0,8);
  if (!postal && !words?.length) throw new AddressError();
  return (await db.query<RegionChoice>(`SELECT code AS "regionCode",village,district_code AS "districtCode",district,
    regency_code AS "regencyCode",regency,province_code AS "provinceCode",province,postal_codes AS "postalCodes"
    FROM indonesia_address_regions WHERE ${postal ? 'postal_codes @> ARRAY[$1]::text[]' : "search_vector @@ to_tsquery('simple',$1)"}
    ORDER BY village,regency,district,code LIMIT 20`, [postal ? value : words!.map(w => `${w}:*`).join(' & ')])).rows;
}

// Internal only: callers authenticate the member. Order snapshots are never
// updated here; subsequent transactions may read the latest profile address.
export async function saveMemberAddress(db: Pick<PoolClient, 'query'>, memberId: string, input: {
  name: string; phone: string; details: AddressDetails;
}, initial = false): Promise<void> {
  const details = validateAddressDetails(input.details);
  await assertAddressHierarchy(db, details);
  await db.query(`INSERT INTO member_addresses(member_id,recipient_name,recipient_phone,address_details)
    VALUES($1,$2,$3,$4) ON CONFLICT(member_id) ${initial ? 'DO NOTHING' : `DO UPDATE SET recipient_name=excluded.recipient_name,
      recipient_phone=excluded.recipient_phone,address_details=excluded.address_details,updated_at=clock_timestamp()`}`,
    [memberId,input.name,input.phone,JSON.stringify(details)]);
}
