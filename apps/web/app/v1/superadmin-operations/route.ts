import { getSuperadminRuntime } from '@/lib/superadmin/environment';
import { handleSuperadmin } from '@/lib/superadmin/http';
export const runtime='nodejs';
export const GET=(request:Request)=>handleSuperadmin(request,getSuperadminRuntime);
export const POST=(request:Request)=>handleSuperadmin(request,getSuperadminRuntime);
