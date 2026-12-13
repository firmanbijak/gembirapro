import {createGoogleOAuth,GOOGLE_COOKIE} from './google.ts';
import {getLoginRuntime} from './environment.ts';
import {getPool} from '../member-api/postgres.ts';
import {authError} from './http.ts';
import {LoginError} from './primitives.ts';
import {googleCallbackFailure} from './google-errors.ts';
function runtime(){
  const login=getLoginRuntime();const secret=process.env.HEPIPRO_GOOGLE_OAUTH_SECRET;
  if(!secret)throw new LoginError('UNAVAILABLE');
  return {origin:login.origin,service:createGoogleOAuth(getPool(),login.service,secret,login.origin)};
}
function flowCookie(value:string,maxAge=300){return `${GOOGLE_COOKIE}=${value}; Path=/; Secure; HttpOnly; SameSite=Lax; Max-Age=${maxAge}`;}
export async function handleGoogle(request:Request,action:string,loadRuntime=runtime){
  let callback=false;
  try{
    const {origin,service}=loadRuntime(),cookie=request.headers.get('cookie'),url=new URL(request.url);
    if(action==='callback'){
      callback=true;if(request.method!=='GET')throw new LoginError('INVALID_INPUT');
      const states=url.searchParams.getAll('state'),codes=url.searchParams.getAll('code');
      const cookies=(cookie??'').split(';').map(s=>s.trim()).filter(s=>s.startsWith(GOOGLE_COOKIE+'='));
      if(states.length!==1||codes.length!==1||cookies.length!==1||url.searchParams.has('error'))throw new LoginError('INVALID_INPUT');
      const result=await service.callback(states[0],cookies[0].slice(GOOGLE_COOKIE.length+1),codes[0]);
      const response=new Response(null,{status:303,headers:{Location:origin+(result.linked?'/dashboard/akun?google=linked':result.login?.state==='MFA_REQUIRED'?'/login/google-mfa':'/login/google-complete'),
        'Cache-Control':'no-store','Referrer-Policy':'no-referrer'}});
      response.headers.append('Set-Cookie',flowCookie('',0));
      if(result.login){const c=result.login.cookie;response.headers.append('Set-Cookie',`${c.name}=${c.value}; Path=/; Secure; HttpOnly; SameSite=Strict; Max-Age=${c.maxAge}`);}
      return response;
    }
    if(request.method==='GET'&&['status','settings','linked'].includes(action)){
      const data=action==='status'?{enabled:await service.configured()}:action==='settings'?await service.settings(cookie):await service.linked(cookie);
      return Response.json(data,{headers:{'Cache-Control':'no-store'}});
    }
    if(request.method!=='POST')return new Response(null,{status:405});
    if(request.headers.get('origin')!==origin||request.headers.get('sec-fetch-site')==='cross-site')throw new LoginError('FORBIDDEN');
    if(!request.headers.get('content-type')?.startsWith('application/json'))throw new LoginError('INVALID_INPUT');
    const reader=request.body?.getReader();if(!reader)throw new LoginError('INVALID_INPUT');
    const chunks:Uint8Array[]=[];let size=0;
    try{for(;;){const r=await reader.read();if(r.done)break;size+=r.value.length;if(size>8192){await reader.cancel();throw new LoginError('INVALID_INPUT');}chunks.push(r.value);}}
    finally{reader.releaseLock();}
    const body=JSON.parse(Buffer.concat(chunks).toString());
    if(!body||typeof body!=='object'||Array.isArray(body))throw new LoginError('INVALID_INPUT');
    if(action==='settings')return Response.json(await service.configure(cookie,body),{headers:{'Cache-Control':'no-store'}});
    if(!['start','link','unlink'].includes(action)||Object.keys(body).sort().join(',')!==(action==='start'?'':'password'))throw new LoginError('INVALID_INPUT');
    if(action==='unlink')return Response.json(await service.unlink(cookie,body.password),{headers:{'Cache-Control':'no-store'}});
    const result=await service.start(cookie,action==='link'?'LINK':'LOGIN',body.password);
    return Response.json({url:result.url},{headers:{'Set-Cookie':flowCookie(result.browser),'Cache-Control':'no-store'}});
  }catch(error){
    if(callback){
      const origin=process.env.HEPIPRO_AUTH_ORIGIN;
      if(origin&&new URL(origin).protocol==='https:')return new Response(null,{status:303,headers:{Location:origin+'/login?google='+googleCallbackFailure(error),
        'Set-Cookie':flowCookie('',0),'Cache-Control':'no-store','Referrer-Policy':'no-referrer'}});
    }
    return authError(error);
  }
}
