import {handleGoogle} from '../../../../../lib/auth/google-http.ts';
export const runtime='nodejs';
type Context={params:Promise<{action:string}>};
export async function GET(request:Request,context:Context){return handleGoogle(request,(await context.params).action);}
export async function POST(request:Request,context:Context){return handleGoogle(request,(await context.params).action);}
