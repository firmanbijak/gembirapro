import { authError } from '../auth/http.ts';
import { CrmError } from './primitives.ts';
import { crmBody } from './http.ts';
import type { createCrmPrograms } from './programs.ts';
export async function handleCrmPrograms(request: Request, runtime: () => { origin: string; service: ReturnType<typeof createCrmPrograms> }) {
  const headers = { 'Cache-Control': 'no-store', Vary: 'Cookie' };
  try {
    const { origin, service } = runtime(), cookie = request.headers.get('cookie');
    if (new URL(request.url).search) throw new CrmError('INVALID_INPUT');
    if (request.method === 'GET') return Response.json(await service.read(cookie), { headers });
    if (request.method === 'POST') return Response.json(await service.write(cookie, await crmBody(request, origin, 262144)), { headers });
    return new Response(null, { status: 405, headers });
  } catch (error) {
    if (error instanceof CrmError) return Response.json({ error: error.code }, { status: { INVALID_INPUT: 400, CONFLICT: 409, NOT_FOUND: 404, UNAVAILABLE: 503 }[error.code], headers });
    return authError(error);
  }
}
