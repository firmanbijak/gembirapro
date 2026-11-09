import { getPool } from '../member-api/postgres.ts';
import { getLoginRuntime } from '../auth/environment.ts';
import { getVoucherPurchaseRuntime } from '../vouchers/purchase-environment.ts';
import { createMemberDashboard } from './service.ts';
export function getDashboardRuntime(){
  const login=getLoginRuntime();
  return {origin:login.origin,service:createMemberDashboard(getPool(),login.service,getVoucherPurchaseRuntime())};
}
