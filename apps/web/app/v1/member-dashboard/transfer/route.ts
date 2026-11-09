import { handleDashboard } from '@/lib/dashboard/http';
import { getDashboardRuntime } from '@/lib/dashboard/environment';
export const runtime='nodejs';
export const POST=(request:Request)=>handleDashboard(request,'transfer',getDashboardRuntime);
