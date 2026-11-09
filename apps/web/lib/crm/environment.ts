import { getPool } from '../member-api/postgres.ts';
import { getLoginRuntime } from '../auth/environment.ts';
import { verificationFromEnvironment } from '../verification/environment.ts';
import { createMemberCrm } from './service.ts';
import { createReferralCapture } from './capture.ts';
import { CrmError } from './primitives.ts';
import { createCrmPrograms } from './programs.ts';

function required(key: string) { const value = process.env[key]; if (!value) throw new CrmError('UNAVAILABLE'); return value; }
export function getCrmRuntime() {
  const login = getLoginRuntime();
  return { origin: login.origin, service: createMemberCrm(login.service, required('HEPIPRO_VERIFICATION_FINGERPRINT_SECRET')) };
}
export function getCrmProgramsRuntime() {
  const login = getLoginRuntime();
  return { origin: login.origin, service: createCrmPrograms(login.service) };
}
export function getReferralCaptureRuntime() {
  const origin = required('HEPIPRO_AUTH_ORIGIN');
  try { const url = new URL(origin); if (url.origin !== origin || url.protocol !== 'https:') throw new Error(); } catch { throw new CrmError('UNAVAILABLE'); }
  const seconds = required('HEPIPRO_VERIFICATION_PROCESS_SECONDS');
  if (!/^[1-9][0-9]*$/.test(seconds)) throw new CrmError('UNAVAILABLE');
  return { origin, contextSeconds: Number(seconds), service: createReferralCapture({
    pool: getPool(), secret: required('HEPIPRO_AUTH_SECRET'), contextSeconds: Number(seconds),
    verification: () => verificationFromEnvironment(getPool(), process.env, 'crm_capture'),
  }) };
}
