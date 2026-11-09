import { handleDashboard } from '@/lib/dashboard/http';
import { getDashboardRuntime } from '@/lib/dashboard/environment';
export const runtime='nodejs';
export const GET=(request:Request)=>handleDashboard(request,'read',getDashboardRuntime);
