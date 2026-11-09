import { getCrmRuntime } from '@/lib/crm/environment';
import { handleCrm } from '@/lib/crm/http';
export const runtime = 'nodejs';
export const GET = (request: Request) => handleCrm(request, getCrmRuntime);
export const POST = (request: Request) => handleCrm(request, getCrmRuntime);
