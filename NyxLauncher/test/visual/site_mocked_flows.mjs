import { chromium } from '/opt/npm-tools/node_modules/playwright/index.mjs';
const b = await chromium.launch();
const ctx = await b.newContext();
const pg = await ctx.newPage();
const errs=[]; pg.on('pageerror', e=>errs.push(String(e)));
const B='http://localhost:8787';
const seen=[];
const json=(route,obj,status=200)=>route.fulfill({status,contentType:'application/json',headers:{'access-control-allow-origin':'*'},body:JSON.stringify(obj)});
await ctx.route('**/auth/v1/settings', r=>json(r,{external:{discord:true,google:false,github:true,email:true}}));
await ctx.route('**/auth/v1/oauth/authorizations/**', async r=>{
  const req=r.request(); seen.push(req.method()+' '+new URL(req.url()).pathname+' auth='+(req.headers().authorization||'').slice(0,12)+' body='+(req.postData()||''));
  if(req.method()==='GET') return json(r,{authorization_id:'abcdefgh12345',client:{client_name:'Cool App',client_uri:'https://cool.example/app',logo_uri:''},user:{id:'u',email:'me@x.pl'},scope:'openid email'});
  const act=JSON.parse(req.postData()).action;
  return json(r,{redirect_url: act==='approve'?'https://cool.example/cb?code=123':'https://cool.example/cb?error=access_denied'});
});
await ctx.route('https://cool.example/**', r=>r.fulfill({status:200,contentType:'text/html',body:'<h1>client app</h1>'}));
const sess=JSON.stringify({access_token:'tok123',refresh_token:'r',expires_at:Math.floor(Date.now()/1000)+3600});
await pg.addInitScript(s=>{ if(!localStorage.getItem('nyx_session')) localStorage.setItem('nyx_session',s); }, sess);

// consent: approve
await pg.goto(B+'/oauth/consent/?authorization_id=abcdefgh12345'); await pg.waitForSelector('.scopes');
console.log('CONSENT page:', (await pg.locator('main').innerText()).replace(/\s+/g,' '));
await pg.getByRole('button',{name:'Approve'}).click(); await pg.waitForURL('https://cool.example/**');
console.log('approved ->', pg.url());
// consent: deny
await pg.goto(B+'/oauth/consent/?authorization_id=abcdefgh12345'); await pg.waitForSelector('.scopes');
await pg.getByRole('button',{name:'Deny'}).click(); await pg.waitForURL('https://cool.example/**');
console.log('denied ->', pg.url());
console.log(seen.join('\n'));

// social buttons (signed out)
const p2 = await ctx.newPage(); await p2.addInitScript(()=>localStorage.removeItem('nyx_session'));
await p2.goto(B+'/account.html'); await p2.waitForSelector('.social .btn');
console.log('SOCIAL:', await p2.locator('.social .btn').allInnerTexts());
await p2.route('**/auth/v1/authorize**', r=>r.fulfill({status:200,body:'authorize '+r.request().url()}));
await p2.getByRole('button',{name:'Continue with Discord'}).click(); await p2.waitForTimeout(500);
console.log('authorize url:', decodeURIComponent(p2.url()));
// social return with tokens in hash -> session saved, goes to profile step
await ctx.route('**/functions/v1/api/me', r=>json(r,{error:'Choose a username first.',code:'no_profile'},404));
const p3 = await ctx.newPage(); await p3.addInitScript(()=>{ if(!sessionStorage.getItem('x')){sessionStorage.setItem('x','1'); localStorage.removeItem('nyx_session');} });
await p3.goto(B+'/account.html#access_token=SOCIALTOK&refresh_token=rr&expires_in=3600&token_type=bearer&provider_token=zzz'); await p3.waitForTimeout(800);
console.log('after social:', (await p3.locator('main').innerText()).replace(/\s+/g,' ').slice(0,90), '| saved token:', await p3.evaluate(()=>JSON.parse(localStorage.getItem('nyx_session')).access_token), '| hash:', JSON.stringify(await p3.evaluate(()=>location.hash)));

// admin News tab
let posts=[{id:7,title:'Hello',body:'Body text',tag:'launch',createdAt:Date.now()}];
await ctx.route('**/functions/v1/api/me', r=>json(r,{username:'Admin',email:'a@x.pl',createdAt:Date.now(),minecraft:null,skin:null,isAdmin:true}));
await ctx.route('**/functions/v1/api/news**', async r=>{ const m=r.request().method();
  if(m==='GET') return json(r,{items:posts});
  if(m==='POST'){ const b=JSON.parse(r.request().postData()); posts=[{id:8,...b,createdAt:Date.now()},...posts]; return json(r,posts[0]); }
  posts=posts.filter(p=>p.id!==7); return json(r,{ok:true}); });
const p4 = await ctx.newPage(); await p4.addInitScript(s=>localStorage.setItem('nyx_session',s), sess);
p4.on('dialog', d=>d.accept());
await p4.goto(B+'/account.html'); await p4.getByRole('button',{name:'News',exact:true}).click(); await p4.waitForSelector('.news-item');
await p4.locator('input[type=text]').first().fill('Fresh <i>post</i>'); await p4.locator('textarea').fill('Line 1'); await p4.getByRole('button',{name:'Publish'}).click(); await p4.waitForTimeout(500);
console.log('NEWS admin list:', await p4.locator('.news-item h3').allInnerTexts(), '| italic injected:', await p4.locator('.news-item i').count());
await p4.getByRole('button',{name:'Delete'}).last().click(); await p4.waitForTimeout(500);
console.log('after delete:', await p4.locator('.news-item h3').allInnerTexts());
console.log('ERRORS:', JSON.stringify(errs));
await b.close();
