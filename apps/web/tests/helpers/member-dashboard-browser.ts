import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { mkdir } from 'node:fs/promises';
import { SESSION_COOKIE } from '../../lib/auth/primitives.ts';
import { handleDashboard } from '../../lib/dashboard/http.ts';
import { handleAuth } from '../../lib/auth/http.ts';
import type { createMemberDashboard } from '../../lib/dashboard/service.ts';
import type { createLoginService } from '../../lib/auth/service.ts';

type Actor={code:string;cookie:string};
// Only called by the disposable PostgreSQL integration fixture. No fixture
// issuer, synthetic payment or browser adapter is reachable in the application.
export async function testDashboardBrowser(input:{service:ReturnType<typeof createMemberDashboard>;auth:ReturnType<typeof createLoginService>;owner:Actor;recipient:Actor;shipping:Actor}){
  const origin='https://hepipro.test';const frontend=process.env.HEPIPRO_BROWSER_APP_URL!;
  const server=createServer(async(req,res)=>{
    try{
      const chunks:Buffer[]=[];for await(const chunk of req)chunks.push(Buffer.from(chunk));
      const headers=new Headers();for(const [key,value] of Object.entries(req.headers))if(value)headers.set(key,Array.isArray(value)?value.join(';'):value);
      const request=new Request(origin+req.url,{method:req.method,headers,body:req.method==='POST'?Buffer.concat(chunks):undefined});
      const response=req.url?.startsWith('/v1/auth/logout')
        ?await handleAuth(request,'logout',()=>({service:input.auth,origin}))
        :await handleDashboard(request,req.method==='POST'?'transfer':'read',()=>({service:input.service,origin}));
      res.writeHead(response.status,Object.fromEntries(response.headers));res.end(Buffer.from(await response.arrayBuffer()));
    }catch{res.writeHead(500);res.end();}
  });
  await new Promise<void>(resolve=>server.listen(Number(process.env.HEPIPRO_DASHBOARD_FIXTURE_PORT),'127.0.0.1',resolve));
  const address=server.address();assert.ok(address&&typeof address==='object');const backend=`http://127.0.0.1:${address.port}`;
  const {chromium}=await import(process.env.HEPIPRO_PLAYWRIGHT_MODULE!);
  const browser=await chromium.launch({headless:true,args:['--no-sandbox']});
  try{
    const context=await browser.newContext({viewport:{width:1440,height:1000},permissions:['clipboard-read','clipboard-write']});
    await context.route(`${origin}/**`,async(route:{request:()=>{url:()=>string};fetch:(opts:unknown)=>Promise<unknown>;fulfill:(opts:unknown)=>Promise<void>})=>{
      const requested=new URL(route.request().url());
      const target=requested.pathname.startsWith('/v1/member-dashboard')||requested.pathname==='/v1/auth/logout'?backend:frontend;
      await route.fulfill({response:await route.fetch({url:target+requested.pathname+requested.search})});
    });
    async function session(actor:Actor){await context.clearCookies();await context.addCookies([{name:SESSION_COOKIE,value:actor.cookie.slice(SESSION_COOKIE.length+1),domain:'hepipro.test',path:'/',httpOnly:true,secure:true,sameSite:'Strict'}]);}
    await session(input.owner);const page=await context.newPage();const errors:string[]=[];page.on('pageerror',()=>errors.push('browser-script-error'));
    await page.goto(`${origin}/dashboard`);await page.waitForLoadState('networkidle');await page.bringToFront();await page.getByRole('heading',{name:'Dashboard Member',exact:true}).waitFor();
    assert.equal(await page.locator('main').evaluate((element:HTMLElement)=>getComputedStyle(element.parentElement!).backgroundColor),'rgb(245, 249, 255)','Brand Kit CSS Modules must be applied');
    assert.ok((await page.locator('#jaringan').innerText()).includes(input.owner.code));
    const before=await input.service.read(input.owner.cookie);
    assert.ok((await page.locator('#jaringan').innerText()).includes(`${before.network.active} dari ${before.network.total}`));
    assert.ok(await page.getByRole('link',{name:/Daftarkan Member Baru/}).count());
    const screenshotDir=process.env.HEPIPRO_BROWSER_SCREENSHOT_DIR!;await mkdir(screenshotDir,{recursive:true});
    for(const width of [320,390,768,1440]){
      await page.setViewportSize({width,height:1000});
      assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth),`horizontal overflow at ${width}px`);
      assert.equal(await page.locator('input[type=checkbox]:enabled').count(),before.wallet!.vouchers.filter(v=>v.status==='Available').length);
      await page.screenshot({path:`${screenshotDir}/dashboard-${width}.png`,fullPage:true});
    }
    await page.getByRole('button',{name:'Salin link referral',exact:true}).click();
    await page.getByRole('status').filter({hasText:'Link referral disalin.'}).waitFor();
    assert.equal(await page.evaluate(()=>navigator.clipboard.readText()),`https://hepipro.com/${input.owner.code.toLowerCase()}`);
    // Exercise both a single transfer and an atomic bulk using the real browser UI.
    for(const [quantity,width] of [[1,1440],[2,390]]){
      await page.setViewportSize({width,height:900});
      const checkboxes=page.locator('input[type=checkbox]:enabled');
      for(let i=0;i<quantity;i++)await checkboxes.nth(i).check();
      await page.getByLabel('Kode member penerima',{exact:true}).fill(input.recipient.code.toLowerCase());
      await page.getByRole('button',{name:`Transfer ${quantity} PIN`,exact:true}).click();
      await page.getByRole('button',{name:'Konfirmasi transfer',exact:true}).click();
      await page.getByRole('status').filter({hasText:'Transfer berhasil. Semua PIN telah dipindahkan.'}).waitFor();
      await page.waitForFunction(()=>document.querySelectorAll('input[type=checkbox]:checked').length===0);
      const current=await input.service.read(input.owner.cookie);
      assert.equal(BigInt(current.wallet!.available),BigInt(before.wallet!.available)-BigInt(quantity===1?1:3));
      assert.equal(current.history[0].recipient,input.recipient.code);
      await page.waitForFunction((count:number)=>document.querySelectorAll('input[type=checkbox]:enabled').length===count,current.wallet!.vouchers.filter(v=>v.status==='Available').length);
    }
    await session(input.shipping);await page.reload();
    await page.getByRole('heading',{name:'Dashboard Member',exact:true}).waitFor();
    assert.ok((await page.locator('#pesanan').innerText()).includes('Menunggu Proses'));
    assert.ok((await page.locator('#pesanan').innerText()).includes('Synthetic dashboard product'));
    assert.ok(!(await page.locator('#pesanan').innerText()).includes('Pembelian PIN'));
    await page.getByRole('button',{name:'Keluar akun',exact:true}).click();
    await page.getByText('Dashboard memerlukan sesi akun Aktif yang sah.',{exact:true}).waitFor();
    assert.equal(await page.evaluate(async()=>{const response=await fetch('/v1/member-dashboard');return response.status;}),401);
    assert.deepEqual(errors,[]);await context.close();
  }finally{await browser.close();await new Promise<void>(resolve=>server.close(()=>resolve()));}
}
