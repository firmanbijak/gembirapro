import { getCrmProgramsRuntime } from '@/lib/crm/environment';
import { handleCrmPrograms } from '@/lib/crm/program-http';
export const runtime = 'nodejs';
export const GET = (request: Request) => handleCrmPrograms(request, getCrmProgramsRuntime);
export const POST = (request: Request) => handleCrmPrograms(request, getCrmProgramsRuntime);
