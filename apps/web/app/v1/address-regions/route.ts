import { handleAddressRegions } from '../../../lib/addresses/http.ts';
import { getPool } from '../../../lib/member-api/postgres.ts';

export async function GET(request:Request){
  return handleAddressRegions(request,()=>({pool:getPool(),secret:process.env.HEPIPRO_AUTH_SECRET??''}));
}
