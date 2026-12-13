// Check the new opaque cookie through the existing session endpoint before
// navigating. A full navigation avoids reusing the pending MFA router state.
export async function completeGoogleLogin(request:typeof fetch,navigate:(path:string)=>void){
  const response=await request('/v1/auth/session',{credentials:'same-origin',cache:'no-store'});
  if(!response.ok)throw new Error('Sesi belum dapat diverifikasi. Silakan coba kembali.');
  const session=await response.json();
  if(typeof session?.memberId!=='string'||typeof session.role!=='string')throw new Error('Sesi belum dapat diverifikasi. Silakan coba kembali.');
  navigate(session.role==='Superadmin'?'/superadmin':'/dashboard');
}
