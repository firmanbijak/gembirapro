import { getPool } from '../member-api/postgres.ts';
import { getLoginRuntime } from '../auth/environment.ts';
import { getVoucherPurchaseRuntime } from '../vouchers/purchase-environment.ts';
import { createRegistrationConfiguration } from '../registration/configuration.ts';
import { verificationFromEnvironment } from '../verification/environment.ts';
import { createSuperadminOperations } from './service.ts';
export function getSuperadminRuntime(){
 const pool=getPool(),login=getLoginRuntime();
 return {origin:login.origin,service:createSuperadminOperations({pool,auth:login.service,purchases:getVoucherPurchaseRuntime(),configuration:createRegistrationConfiguration(pool,login.service),verification:verificationFromEnvironment(pool)})};
}
