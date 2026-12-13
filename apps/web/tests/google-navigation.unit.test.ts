import test from 'node:test';
import assert from 'node:assert/strict';
import {completeGoogleLogin} from '../lib/auth/google-navigation.ts';

test('Google completion and MFA navigate directly by verified session role with no login hop',async()=>{
  for(const [role,target] of [['Member','/dashboard'],['Superadmin','/superadmin'],['Admin','/dashboard']]){
    const paths:string[]=[];
    const request=(async(url,options)=>{
      assert.equal(url,'/v1/auth/session');assert.equal(options?.cache,'no-store');assert.equal(options?.credentials,'same-origin');
      return Response.json({memberId:'123',role});
    }) as typeof fetch;
    await completeGoogleLogin(request,path=>paths.push(path));assert.deepEqual(paths,[target]);
  }
});
test('pending, expired and malformed sessions cannot navigate to a dashboard',async()=>{
  for(const response of [new Response(null,{status:401}),new Response(null,{status:503}),Response.json({state:'MFA_REQUIRED'}),Response.json({memberId:123,role:'Superadmin'})]){
    let navigated=false;
    await assert.rejects(completeGoogleLogin((async()=>response) as typeof fetch,()=>{navigated=true;}));
    assert.equal(navigated,false);
  }
});
