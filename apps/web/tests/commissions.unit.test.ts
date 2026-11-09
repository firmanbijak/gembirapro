import assert from 'node:assert/strict';
import test from 'node:test';
import { amount, maximumRegistration, planAllocations, type Rates } from '../lib/commissions/rules.ts';
const rates: Rates = { hsFirst5: '800000', hs6plus: '1000000', hsRo: '17', hg: Array(10).fill('25000'), hsu: '200000' };
const chain = Array.from({ length: 10 }, (_, i) => String(i + 1));
const eligible = { hs: true, hg: Array(10).fill(true), hsu: true };
const matrix = { id: '100', ownerId: '50', rootId: '60', depth: 25 };
const total = (allocations: ReturnType<typeof planAllocations>) => allocations.reduce((sum, a) => sum + BigInt(a.amountIdr), BigInt(0)).toString();
test('PRD HS fifth/sixth, maximum example and exclusive HSU', () => {
  const fifth = planAllocations({ kind: 'REGISTRATION', rates, sponsorChain: chain, closingOrdinal: BigInt(5), eligibility: eligible, matrix, matrixOwnerQualified: true });
  assert.equal(fifth.length, 12); assert.equal(total(fifth), '1250000'); assert.equal(fifth[0].amountIdr, '800000');
  const sixth = planAllocations({ kind: 'REGISTRATION', rates, sponsorChain: chain, closingOrdinal: BigInt(6), eligibility: eligible, matrix, matrixOwnerQualified: true });
  assert.equal(total(sixth), '1250000'); assert.equal(sixth[0].amountIdr, '1000000'); assert.equal(sixth.filter(a => a.kind === 'HSU').length, 0);
  assert.equal(maximumRegistration(rates), '1250000');
  assert.equal(total(planAllocations({ kind: 'REGISTRATION', rates, sponsorChain: chain, closingOrdinal: BigInt(1), eligibility: eligible, matrix: null, matrixOwnerQualified: false })), '1050000');
});
test('HG is bounded at 10 unique generations; short chain and per-generation rates', () => {
  const result = planAllocations({ kind: 'RO', rates: { ...rates, hg: chain }, sponsorChain: chain.slice(0, 2), closingOrdinal: null, eligibility: eligible, matrix: null, matrixOwnerQualified: false });
  assert.deepEqual(result.filter(a => a.kind === 'HG').map(a => [a.generation, a.amountIdr]), [[1, '1'], [2, '2']]);
  assert.throws(() => planAllocations({ kind: 'RO', rates, sponsorChain: [...chain, '11'], closingOrdinal: null, eligibility: eligible, matrix: null, matrixOwnerQualified: false }));
});
test('zero rates, ineligible recipients and non-Qualified matrix never allocate', () => {
  const empty = { ...rates, hsRo: '0', hg: Array(10).fill('0'), hsu: '0' };
  assert.deepEqual(planAllocations({ kind: 'RO', rates: empty, sponsorChain: chain, closingOrdinal: null, eligibility: eligible, matrix, matrixOwnerQualified: true }), []);
  const result = planAllocations({ kind: 'RO', rates, sponsorChain: chain, closingOrdinal: null, eligibility: { hs: false, hg: Array(10).fill(false), hsu: true }, matrix, matrixOwnerQualified: false });
  assert.deepEqual(result, []);
});
test('integer Rupiah, NULL/TBD, unsafe or fractional numbers fail closed; example is not a hard cap', () => {
  for (const bad of [null, undefined, -1, 25000, '1.5', '-1', '01', '9223372036854775808']) assert.throws(() => amount(bad));
  assert.equal(amount('9223372036854775807').toString(), '9223372036854775807');
  assert.throws(() => maximumRegistration({ ...rates, hg: [null, ...rates.hg.slice(1)] }));
  assert.equal(maximumRegistration({ ...rates, hsFirst5: '2000000' }), '2450000');
});
test('RO uses flat HS and existing matrix, never registration tier', () => {
  const result = planAllocations({ kind: 'RO', rates, sponsorChain: chain, closingOrdinal: null, eligibility: eligible, matrix, matrixOwnerQualified: true });
  assert.equal(result[0].amountIdr, '17'); assert.equal(result.at(-1)?.matrixPositionId, '100');
  assert.throws(() => planAllocations({ kind: 'RO', rates, sponsorChain: chain, closingOrdinal: BigInt(6), eligibility: eligible, matrix, matrixOwnerQualified: true }));
});
test('PRD duplication 10 closings through Gen 10 is exact beyond Number precision', () => {
  let members = BigInt(0), hg = BigInt(0), hsu = BigInt(0);
  for (let generation = 1; generation <= 10; generation++) {
    members += BigInt(10) ** BigInt(generation); hg += BigInt(10) ** BigInt(generation) * BigInt(25000);
    if (generation >= 2) hsu += BigInt(5) ** BigInt(generation) * BigInt(200000);
  }
  const hs = BigInt(5) * BigInt(800000) + BigInt(5) * BigInt(1000000);
  assert.equal(members.toString(), '11111111110'); assert.equal(hs.toString(), '9000000');
  assert.equal(hg.toString(), '277777777750000'); assert.equal(hsu.toString(), '2441405000000');
  assert.equal((hs + hg + hsu).toString(), '280219191750000');
});
