import { authError } from '../auth/http.ts';
import { LoginError } from '../auth/primitives.ts';
import type { getCrmRuntime, getReferralCaptureRuntime } from './environment.ts';
import { CrmError, shape } from './primitives.ts';

type CrmRuntime = ReturnType<typeof getCrmRuntime>;
type CaptureRuntime = ReturnType<typeof getReferralCaptureRuntime>;
const cookieName = '__Host-hepipro-crm-capture';
const json = (value: unknown, status = 200) => Response.json(value, { status, headers: { 'Cache-Control': 'no-store', Vary: 'Cookie' } });
function errorResponse(error: unknown) {
  if (error instanceof CrmError) return json({ error: error.code }, { INVALID_INPUT: 400, NOT_FOUND: 404, CONFLICT: 409, UNAVAILABLE: 503 }[error.code]);
  return authError(error);
}
export async function crmBody(request: Request, origin: string, limit = 16384) {
  if (request.headers.get('origin') !== origin || request.headers.get('sec-fetch-site') === 'cross-site') throw new LoginError('FORBIDDEN');
  if (request.headers.get('content-type')?.split(';')[0] !== 'application/json' || !request.body) throw new CrmError('INVALID_INPUT');
  const reader = request.body.getReader(), chunks: Uint8Array[] = []; let size = 0;
  try {
    for (;;) { const part = await reader.read(); if (part.done) break; size += part.value.length;
      if (size > limit) { await reader.cancel(); throw new CrmError('INVALID_INPUT'); } chunks.push(part.value); }
  } finally { reader.releaseLock(); }
  try {
    const value: unknown = JSON.parse(Buffer.concat(chunks).toString());
    if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error();
    return value as Record<string, unknown>;
  } catch { throw new CrmError('INVALID_INPUT'); }
}
export async function handleCrm(request: Request, runtime: () => CrmRuntime) {
  try {
    if (!['GET', 'POST'].includes(request.method)) return json({ error: 'METHOD_NOT_ALLOWED' }, 405);
    const { service, origin } = runtime(), cookie = request.headers.get('cookie');
    const query = new URL(request.url).searchParams;
    if ([...query.keys()].some(key => !['leadId', 'afterId', 'stage'].includes(key)) || [...query.keys()].some(key => query.getAll(key).length !== 1)) throw new CrmError('INVALID_INPUT');
    if (request.method === 'POST') return json(await service.write(cookie, await crmBody(request, origin)));
    if (query.has('leadId')) {
      if (query.size !== 1) throw new CrmError('INVALID_INPUT');
      return json(await service.detail(cookie, query.get('leadId')!));
    }
    return json(await service.read(cookie, { afterId: query.get('afterId') ?? undefined, stage: query.get('stage') ?? undefined }));
  } catch (error) { return errorResponse(error); }
}
export async function handleReferralCapture(request: Request, runtime: () => CaptureRuntime) {
  try {
    if (!['GET', 'POST'].includes(request.method)) return json({ error: 'METHOD_NOT_ALLOWED' }, 405);
    const { service, origin, contextSeconds } = runtime();
    if (request.method === 'GET') {
      const query = new URL(request.url).searchParams;
      if (query.size !== 1 || !query.has('ref')) throw new CrmError('INVALID_INPUT');
      return json(await service.info(query.get('ref')!));
    }
    const value = await crmBody(request, origin);
    if (value.action === 'start') {
      const { action: _action, ...input } = value; void _action;
      const token = await service.start(input);
      const response = json({ status: 'Sent' });
      response.headers.set('Set-Cookie', `${cookieName}=${token}; Path=/; Secure; HttpOnly; SameSite=Strict; Max-Age=${contextSeconds}`);
      return response;
    }
    shape(value, ['action', 'code']);
    if (value.action !== 'verify') throw new CrmError('INVALID_INPUT');
    const tokens = (request.headers.get('cookie') ?? '').split(';').map(c => c.trim()).filter(c => c.startsWith(cookieName + '='));
    if (tokens.length !== 1) throw new CrmError('CONFLICT');
    return json(await service.verify(tokens[0].slice(cookieName.length + 1), value.code));
  } catch (error) { return errorResponse(error); }
}
