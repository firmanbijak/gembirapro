import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { mkdir } from 'node:fs/promises';
import { SESSION_COOKIE } from '../../lib/auth/primitives.ts';
import { handleSuperadmin } from '../../lib/superadmin/http.ts';
import { handleManualPayment } from '../../lib/payments/http.ts';
import type { createSuperadminOperations } from '../../lib/superadmin/service.ts';
import type { createLoginService } from '../../lib/auth/service.ts';
import type { createManualBankService } from '../../lib/payments/manual-bank.ts';
import type { getManualPaymentRuntime } from '../../lib/payments/environment.ts';
type Actor={id:string;cookie:string};
// Synthetic identities, bank statements and prices only exist in the disposable
// DB fixture. The browser executes the real UI and authenticated HTTP handlers.
export async function testSuperadminBrowser(input:{ops:ReturnType<typeof createSuperadminOperations>;auth:ReturnType<typeof createLoginService>;payments:ReturnType<typeof createManualBankService>;sa:Actor;buyer:Actor;orderId:string;shippingId:string;manualId:string}){
 const origin='https://hepipro.test',frontend=process.env.HEPIPRO_BROWSER_APP_URL!;
 const server=createServer(async(req,res)=>{
  try{
   const chunks:Buffer[]=[];for await(const c of req)chunks.push(Buffer.from(c));const headers=new Headers();
   for(const [key,value] of Object.entries(req.headers))if(value)headers.set(key,Array.isArray(value)?value.join(';'):value);
   const request=new Request(origin+req.url,{method:req.method,headers,body:req.method==='POST'?Buffer.concat(chunks):undefined});
   const pathname=new URL(request.url).pathname;let response:Response;
   if(pathname.startsWith('/v1/voucher-orders/')){
    const parts=pathname.split('/');const action=parts[4]==='payment-decision'?'decision':parts[4]==='payment-proof'?'proof':'order';
    response=await handleManualPayment(request,action,parts[3],()=>({origin,auth:input.auth,service:input.payments}) as ReturnType<typeof getManualPaymentRuntime>);
   }else response=await handleSuperadmin(request,()=>({origin,service:input.ops}));
   res.writeHead(response.status,Object.fromEntries(response.headers));res.end(Buffer.from(await response.arrayBuffer()));
  }catch{res.writeHead(500);res.end();}
 });
 await new Promise<void>(resolve=>server.listen(Number(process.env.HEPIPRO_SUPERADMIN_FIXTURE_PORT),'127.0.0.1',resolve));
 const address=server.address();assert.ok(address&&typeof address==='object');const backend=`http://127.0.0.1:${address.port}`;
 const {chromium}=await import(process.env.HEPIPRO_PLAYWRIGHT_MODULE!);let browser;
 try{
  browser=await chromium.launch({headless:true,args:['--no-sandbox']});const context=await browser.newContext({viewport:{width:1440,height:1000}});
  await context.route(`${origin}/**`,async(route:{request:()=>{url:()=>string};fetch:(opts:unknown)=>Promise<unknown>;fulfill:(opts:unknown)=>Promise<void>;abort:()=>Promise<void>})=>{
   const url=new URL(route.request().url());const target=url.pathname.startsWith('/v1/superadmin-operations')||url.pathname.startsWith('/v1/voucher-orders/')?backend:frontend;
   // Never propagate route.fetch diagnostics: they can include session headers.
   try{await route.fulfill({response:await route.fetch({url:target+url.pathname+url.search})});}
   catch{await route.abort().catch(()=>{});}
  });
  async function session(actor:Actor){await context.clearCookies();await context.addCookies([{name:SESSION_COOKIE,value:actor.cookie.slice(SESSION_COOKIE.length+1),domain:'hepipro.test',path:'/',secure:true,httpOnly:true,sameSite:'Strict'}]);}
  await session(input.sa);const page=await context.newPage();const errors:string[]=[];page.on('pageerror',()=>errors.push('browser-script-error'));
  await page.goto(`${origin}/superadmin`);await page.waitForLoadState('networkidle');
  await page.getByRole('heading',{name:'Pusat Operasional',exact:true}).waitFor();
  assert.equal(await page.locator('main').evaluate((el:HTMLElement)=>getComputedStyle(el.parentElement!).backgroundColor),'rgb(245, 249, 255)');
  const dir=process.env.HEPIPRO_BROWSER_SCREENSHOT_DIR!;await mkdir(dir,{recursive:true});
  for(const width of [320,390,768,1440]){
   await page.setViewportSize({width,height:1000});await page.screenshot({path:`${dir}/superadmin-${width}.png`,fullPage:true});assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),`overflow ${width}px`);
   await page.screenshot({path:`${dir}/superadmin-${width}.png`,fullPage:true});
   await page.screenshot({path:`${dir}/superadmin-viewport-${width}.png`,fullPage:false});
  }
  assert.equal(await page.getByRole('link',{name:'Rekening bank',exact:true}).getAttribute('href'),'/superadmin/rekening-bank');
  assert.equal(await page.getByRole('link',{name:'Dokumen registrasi',exact:true}).getAttribute('href'),'/superadmin/registrasi');
  await page.getByText('Tambah atau edit paket',{exact:true}).click();
  const catalogue=page.locator('#catalog form').first();
  await catalogue.getByLabel('Kode paket',{exact:true}).fill('BROWSER-TEST');await catalogue.getByLabel('Nama paket',{exact:true}).fill('Synthetic browser product');
  await catalogue.getByLabel('Paket aktif',{exact:true}).check();assert.equal(await catalogue.getByLabel('Alasan perubahan paket',{exact:true}).count(),0);
  await catalogue.getByRole('button',{name:'Simpan paket',exact:true}).click();await page.getByRole('button',{name:'Edit BROWSER-TEST',exact:true}).waitFor();
  await page.getByText('Tambah atau edit grup pembelian',{exact:true}).click();
  const groupForm=page.locator('#groups form');await groupForm.getByLabel('Kode grup',{exact:true}).fill('BROWSER-VC');await groupForm.getByLabel('Referensi kelompok nilai',{exact:true}).fill('browser-equivalence');
  await groupForm.getByLabel('Minimum PIN',{exact:true}).fill('1');await groupForm.getByLabel('Jumlah PIN per grup',{exact:true}).fill('2');
  await groupForm.getByLabel('Harga bruto (Rupiah)',{exact:true}).fill('2000');await groupForm.getByLabel('Rabat grup (Rupiah)',{exact:true}).fill('100');
  await groupForm.getByLabel('Grup aktif',{exact:true}).check();await groupForm.getByLabel('Alasan perubahan grup',{exact:true}).fill('Synthetic isolated price only');
  await groupForm.getByRole('button',{name:'Simpan grup PIN',exact:true}).click();await page.getByRole('button',{name:'Edit BROWSER-VC',exact:true}).waitFor();
  const current=await input.ops.read(input.sa.cookie);const pkg=current.packages.find(p=>p.code==='BROWSER-TEST')!,group=current.groups.find(g=>g.code==='BROWSER-VC')!;
  await page.getByText('Hubungkan paket & grup PIN',{exact:true}).click();
  const mapping=page.locator('#catalog form').nth(1);await mapping.getByLabel('Paket Registrasi',{exact:true}).selectOption(pkg.id);await mapping.getByLabel('Grup sumber nilai PIN',{exact:true}).selectOption(group.id);
  await mapping.getByLabel('Pemetaan aktif',{exact:true}).check();await mapping.getByLabel('Alasan pemetaan',{exact:true}).fill('Synthetic equivalent products');
  await mapping.getByRole('button',{name:'Simpan pemetaan',exact:true}).click();await page.locator('#catalog li').filter({hasText:'BROWSER-TEST → browser-equivalence'}).waitFor();
  await input.ops.write(input.sa.cookie,{action:'packageSpec',packageId:pkg.id,skuRef:'synthetic-browser-sku',
    contents:'Isolated browser product',valueIdr:'2000',productType:'PHYSICAL',reason:'Browser fixture only'});
  await page.getByRole('button',{name:'Perbarui data',exact:true}).click();
  const commission=page.locator('#commissions');
  await commission.getByLabel('Paket Produk untuk komisi',{exact:true}).selectOption(pkg.id);
  await commission.getByLabel('HS closing 1–5 (Rupiah)',{exact:true}).fill('800000');
  await commission.getByLabel('HS closing 6+ (Rupiah)',{exact:true}).fill('1000000');
  await commission.getByText('Tarif HG · Generasi 1–10',{exact:true}).click();
  for(let generation=1;generation<=10;generation++)await commission.getByLabel(`HG Gen ${generation} (Rupiah)`,{exact:true}).fill('25000');
  await commission.getByLabel('HSU (Rupiah)',{exact:true}).fill('200000');
  assert.equal((await input.ops.read(input.sa.cookie)).commissionPlans.releases.some(r=>r.package_id===pkg.id),false);
  await commission.getByRole('button',{name:'Simpan & Aktifkan',exact:true}).click();
  await commission.getByText(/Status plan: Active · versi 1/).waitFor();
  const published=(await input.ops.read(input.sa.cookie));
  const saved=published.commissionConfigs.find(c=>c.packageId===pkg.id)!;
  assert.equal(saved.version,1);assert.equal(saved.maximumIdr,'1250000');assert.equal(saved.rates.hg.length,10);
  assert.equal(published.commissionPlans.releases.find(r=>r.package_id===pkg.id)!.config_id,saved.configId);
  assert.ok(published.commissionPlans.audit.some(a=>a.event==='PLAN_ACTIVATED'&&a.actor===input.sa.id));
  for(const width of [390,1440]){await page.setViewportSize({width,height:1000});await commission.scrollIntoViewIfNeeded();assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));await page.screenshot({path:`${dir}/commission-plan-active-${width}.png`});}

  await page.getByRole('button',{name:`Tinjau #${input.orderId}`,exact:true}).click();const review=page.locator('#orders form');
  await review.getByLabel('Keputusan pembayaran',{exact:true}).selectOption('APPROVED');
  const detail=await input.payments.getOrder(input.sa.cookie,input.orderId);
  await review.getByLabel('Nominal mutasi (Rupiah)',{exact:true}).fill(detail.amountIdr);
  await review.getByLabel('Referensi sumber mutasi',{exact:true}).fill('synthetic-browser-bank-statement');await review.getByLabel('Referensi transaksi bank',{exact:true}).fill('synthetic-browser-bank-mutation');
  await review.getByRole('checkbox').check();await review.getByLabel('Alasan keputusan pembayaran',{exact:true}).fill('Isolated synthetic statement matched');
  await review.getByRole('button',{name:'Simpan keputusan pembayaran',exact:true}).click();await page.locator('#orders tr').filter({hasText:`#${input.orderId}`}).filter({hasText:'Lunas'}).waitFor();
  assert.equal((await input.payments.getOrder(input.sa.cookie,input.orderId)).status,'Lunas');
  await page.setViewportSize({width:390,height:900});
  const ship=page.locator('#shipping article').filter({has:page.getByRole('heading',{name:`Pengiriman #${input.shippingId} · Menunggu Proses`,exact:true})});
  await ship.getByLabel('Alasan perubahan pengiriman',{exact:true}).fill('Synthetic browser processing');await ship.getByRole('button',{name:'Lanjutkan ke Diproses',exact:true}).click();
  await page.getByRole('heading',{name:`Pengiriman #${input.shippingId} · Diproses`,exact:true}).waitFor();
  const manual=page.locator('#manual article').filter({hasText:input.manualId});await manual.getByLabel('Keputusan verifikasi',{exact:true}).selectOption('Rejected');
  await manual.getByLabel('Bukti yang ditinjau',{exact:true}).fill('protected:synthetic-reviewed-evidence');await manual.getByLabel('Alasan keputusan verifikasi',{exact:true}).fill('Synthetic isolated rejection');
  await manual.getByRole('button',{name:'Simpan keputusan verifikasi',exact:true}).click();await manual.waitFor({state:'detached'});
  const memberCode=(await input.ops.read(input.sa.cookie)).members.find(m=>m.id===input.buyer.id)!.member_code;
  const pendingRow=page.locator('#members tbody tr').filter({hasText:'Pending'});assert.equal(await pendingRow.getByRole('button').count(),0);
  for(const [width,label,status] of [[390,'Suspended','Suspend'],[1440,'Active','Aktif']] as const){
   await page.setViewportSize({width,height:1000});
   await page.getByRole('button',{name:`Atur status ${memberCode}`,exact:true}).click();
   const form=page.locator('#members form').nth(1);await form.getByLabel('Alasan perubahan status',{exact:true}).fill('Isolated browser status change');
   await form.screenshot({path:`${dir}/member-status-${width}.png`});
   await form.getByRole('button',{name:`Konfirmasi ${label}`,exact:true}).click();
   await page.locator('#members tbody tr').filter({has:page.locator('td:first-child').filter({hasText:new RegExp(`^${memberCode}$`)})}).filter({hasText:label}).waitFor();
   assert.equal((await input.ops.read(input.sa.cookie)).members.find(m=>m.id===input.buyer.id)!.status,status);
   await form.waitFor({state:'detached'});
  }
  await session(input.buyer);await page.reload();await page.getByRole('heading',{name:'Pusat Operasional',exact:true}).waitFor();
  assert.equal(new URL(page.url()).pathname,'/superadmin'); // Denied page stays stable; no login bounce.
  assert.equal(await page.locator('table').count(),0);assert.equal(await page.evaluate(async()=>{const r=await fetch('/v1/superadmin-operations');return r.status;}),403);
  assert.deepEqual(errors,[]);await context.unrouteAll({behavior:'wait'});await context.close();
 }finally{await browser?.close();await new Promise<void>(resolve=>server.close(()=>resolve()));}
}
