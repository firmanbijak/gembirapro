/** Amounts stay integer Rupiah throughout; no floating point or default positive rates. */
export type CommissionKind = 'HS' | 'HG' | 'HSU';
export type PackageKind = 'REGISTRATION' | 'RO';
export class CommissionError extends Error {
  readonly code: 'INVALID_INPUT' | 'SOURCE_UNAVAILABLE' | 'INELIGIBLE_SOURCE' | 'CONFIG_UNDECIDED' | 'ORDERING_REQUIRED' | 'ATTRIBUTION_UNDECIDED';
  constructor(code: CommissionError['code']) { super(code); this.code = code; }
}
export type Rates = { hsFirst5: string | null; hs6plus: string | null; hsRo: string | null; hg: (string | null)[]; hsu: string | null };
export type Allocation = { kind: CommissionKind; generation: number | null; beneficiaryId: string; amountIdr: string; matrixPositionId: string | null };
export type MatrixPosition = { id: string; ownerId: string; rootId: string; depth: number };
export type Eligibility = { hs: boolean; hg: boolean[]; hsu: boolean };
const MAX_IDR = BigInt('9223372036854775807');
export function amount(value: unknown): bigint {
  if (typeof value !== 'string' || !/^(0|[1-9][0-9]{0,18})$/.test(value) || BigInt(value) > MAX_IDR) throw new CommissionError('CONFIG_UNDECIDED');
  return BigInt(value);
}
export function validateRates(rates: Rates, kind: PackageKind) {
  if (rates.hg.length !== 10) throw new CommissionError('CONFIG_UNDECIDED');
  for (const rate of [...rates.hg, rates.hsu, ...(kind === 'RO' ? [rates.hsRo] : [rates.hsFirst5, rates.hs6plus])]) amount(rate);
}
export function maximumRegistration(rates: Rates): string {
  validateRates(rates, 'REGISTRATION');
  const first = amount(rates.hsFirst5) + amount(rates.hsu), later = amount(rates.hs6plus);
  return (rates.hg.reduce<bigint>((sum, rate) => sum + amount(rate), BigInt(0)) + (first > later ? first : later)).toString();
}
export function planAllocations(input: {
  kind: PackageKind; rates: Rates; sponsorChain: string[]; closingOrdinal: bigint | null;
  eligibility: Eligibility; matrix: MatrixPosition | null; matrixOwnerQualified: boolean;
}): Allocation[] {
  const { kind, rates, sponsorChain, closingOrdinal, eligibility, matrix } = input;
  validateRates(rates, kind);
  if (sponsorChain.length > 10 || new Set(sponsorChain).size !== sponsorChain.length || eligibility.hg.length !== 10
    || (kind === 'REGISTRATION' && (closingOrdinal === null || closingOrdinal < BigInt(1)))
    || (kind === 'RO' && closingOrdinal !== null)) throw new CommissionError('INVALID_INPUT');
  const allocations: Allocation[] = [];
  function add(commission: CommissionKind, beneficiaryId: string | undefined, rate: string | null, generation: number | null = null, position: string | null = null) {
    const value = amount(rate);
    if (value > BigInt(0) && beneficiaryId) allocations.push({ kind: commission, generation, beneficiaryId, amountIdr: value.toString(), matrixPositionId: position });
  }
  if (eligibility.hs) add('HS', sponsorChain[0], kind === 'RO' ? rates.hsRo : closingOrdinal! <= BigInt(5) ? rates.hsFirst5 : rates.hs6plus);
  sponsorChain.forEach((member, index) => { if (eligibility.hg[index]) add('HG', member, rates.hg[index], index + 1); });
  // Registration roots (closing 6+) never earn HSU, regardless of the nominal.
  if (matrix && input.matrixOwnerQualified && eligibility.hsu && (kind === 'RO' || closingOrdinal! <= BigInt(5))) {
    add('HSU', matrix.ownerId, rates.hsu, null, matrix.id);
  }
  return allocations;
}
