import { getPool } from '../../../../lib/member-api/postgres';
import { getLoginRuntime } from '../../../../lib/auth/environment';
import { createMemberIdentity } from '../../../../lib/member-api/identity';
import { handleMemberIdentity } from '../../../../lib/member-api/identity-http';
export const runtime='nodejs';
function configuration(){
 const auth=getLoginRuntime();
 return {origin:auth.origin,service:createMemberIdentity(getPool(),auth.service,process.env.HEPIPRO_AUTH_SECRET??'')};
}
export const GET=(request:Request)=>handleMemberIdentity(request,configuration);
export const POST=(request:Request)=>handleMemberIdentity(request,configuration);
