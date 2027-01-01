import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import {createServer} from 'node:http';
import {DatabaseSync} from 'node:sqlite';
import {readFile} from 'node:fs/promises';
import {join,extname} from 'node:path';
const repo=fileURLToPath(new URL('../',import.meta.url));
const require=createRequire(join(process.env.DJ_BROWSER_PATH??'/tmp/dj-browser','package.json'));
const {chromium}=require('playwright-core');
const chrome=(await import(require.resolve('@sparticuz/chromium'))).default;
const pass='test-only-browser-login-12345';
export async function makeDesk(view={viewport:{width:390,height:844},isMobile:true,hasTouch:true,deviceScaleFactor:1}) {
  const {default:worker}=await import(repo+'/worker/index.ts');
  const db=new DatabaseSync(':memory:');
  db.exec('PRAGMA foreign_keys=ON;');
  for(const name of ['0001_initial','0002_initial_display_timezone','0003_staged_restore','0004_login_rate_limit']) db.exec(await readFile(repo+'/migrations/'+name+'.sql','utf8'));
  const sql={
    prepare(statement){return {bind(...args){const s=db.prepare(statement); return {first:()=>s.get(...args)??null,all:()=>({results:s.all(...args),meta:{changes:0}}),batch:()=>s.columns().length?{results:s.all(...args),meta:{changes:0}}:{meta:s.run(...args),results:[]}};}};},
    async batch(stmts){db.exec('BEGIN');try{const out=stmts.map(s=>s.batch());db.exec('COMMIT');return out;}catch(e){db.exec('ROLLBACK');throw e;}}
  };
  const assets={async fetch(req){
    const url=new URL(req.url);const rel=url.pathname==='/'?'index.html':url.pathname.replace(/^\//,'');
    if(rel.includes('..')||rel==='_worker.js')return new Response('Not found',{status:404});
    const types={'.html':'text/html; charset=utf-8','.js':'application/javascript','.css':'text/css','.svg':'image/svg+xml','.json':'application/json','.png':'image/png','.woff2':'font/woff2'};
    try{return new Response(await readFile(join(repo,'dist',rel)),{headers:{'content-type':types[extname(rel)]??'application/octet-stream'}});}
    catch{return new Response('Not found',{status:404});}
  }};
  const env={DB:sql,ASSETS:assets,DJ_PASSWORD:pass,DJ_SESSION_SECRET:'test-only-browser-session-secret-1234567'};
  const args=chrome.args.filter(x=>!['--single-process','--disable-web-security','--allow-running-insecure-content'].includes(x));
  const server=createServer(async (req,res)=>{
    const chunks=[];
    try{
      for await (const chunk of req)chunks.push(chunk);
      const response=await worker.fetch(new Request(origin+req.url,{method:req.method,headers:req.headers,body:chunks.length?Buffer.concat(chunks):undefined}),env);
      res.writeHead(response.status,Object.fromEntries(response.headers));
      res.end(Buffer.from(await response.arrayBuffer()));
    }catch(error){errors.push(String(error));res.writeHead(500).end();}
  });
  await new Promise((resolve,reject)=>server.once('error',reject).listen(0,'127.0.0.1',resolve));
  const origin='http://127.0.0.1:'+server.address().port;
  const browser=await chromium.launch({executablePath:await chrome.executablePath(),args,headless:true});
  const context=await browser.newContext(view);
  const errors=[];
  browser.once('disconnected',()=>server.close());
  const page=await context.newPage();
  page.on('pageerror',e=>errors.push(String(e)));
  const api=(path,method='GET',body,cookie)=>worker.fetch(new Request(origin+'/api/'+path,{method,headers:{...(method==='GET'?{}:{Origin:origin,'Content-Type':'application/json'}),...(cookie?{Cookie:cookie}:{})},body:body===undefined?undefined:JSON.stringify(body)}),env);
  async function seed(entries) {
    const auth=await api('login','POST',{password:pass});
    const cookie=auth.headers.get('set-cookie').split(';')[0];
    const ids=[];
    for(const [table,body] of entries){const res=await api(table,'POST',body,cookie);if(!res.ok)throw Error(await res.text());ids.push((await res.json()).id);}
    return ids;
  }
  return {page,context,browser,origin,pass,errors,db,seed,api};
}
