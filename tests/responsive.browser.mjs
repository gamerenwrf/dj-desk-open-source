import {fileURLToPath} from 'node:url';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {makeDesk} from './browser-harness.mjs';
import {writeFile} from 'node:fs/promises';
const audit=[];
const widths=[[320,568],[375,667],[390,844],[430,932],[667,375],[768,1024],[1024,768],[1440,900]];
const pages={dashboard:'Обзор',events:'Мероприятия',finance:'Финансы',contacts:'Контакты',setlists:'Музыкальные сеты',checklist:'Чек-листы',settings:'Настройки'};
const big='Сверхдлинноенеразрывноеназвание';
const now=new Date().toISOString();
const tomorrow=new Date(Date.now()+86400000).toISOString();
const failures=[];
const h=await makeDesk({viewport:{width:320,height:568},hasTouch:true,deviceScaleFactor:1});
let page=h.page;
const responseFailures=[];
page.on('response',r=>{if(r.status()>=400)responseFailures.push(r.status()+' '+r.url().split(h.origin).at(-1))});
async function open(hash,title){
 await page.evaluate(hash=>location.hash=hash,hash);
 await page.getByRole('heading',{name:title,exact:true}).first().waitFor({timeout:7500});
 await page.evaluate(async()=>document.fonts.ready);
}
async function inspect(stage){
 const issues=await page.evaluate(()=>{
  const size=innerWidth, height=innerHeight;
  const selectors='header,nav,main,section,article,.w-panel,.panel,.modal,.w-dialog,.panel-head,.w-panel-head,.w-index,.record-line,.record-foot,.w-row,.w-row-copy,.w-choice,.w-field,.field,.page-head,.toolbar,.cal-grid,.mobile-nav,.modal-actions,.w-dialog-footer,.w-dialog-body';
  const failure=[];
  if(document.documentElement.scrollWidth>size+1)failure.push('document width '+document.documentElement.scrollWidth+' / '+size);
  for(const e of document.querySelectorAll(selectors)){
   const r=e.getBoundingClientRect(), c=getComputedStyle(e);
   if(!r.width||!r.height||c.visibility==='hidden'||e.closest('[aria-hidden=true]'))continue;
   if(e.closest('.sr-only')||e.closest('svg')||e.closest('table'))continue;
   const name=String(e.className||e.tagName).slice(0,55);
   if(r.left<-1||r.right>size+1)failure.push('outside '+name+' '+Math.round(r.left)+'…'+Math.round(r.right));
   if(e.scrollWidth>e.clientWidth+3 && !['auto','scroll'].includes(c.overflowX))failure.push('content '+name+' '+e.scrollWidth+' / '+e.clientWidth);
   if(e.matches('dialog[open]')&&(r.top<-1||r.bottom>height+1))failure.push('height '+name+' '+Math.round(r.top)+'…'+Math.round(r.bottom));
  }
  return [...new Set(failure)].slice(0,15);
 });
 audit.push({stage,issues}); if(issues.length)failures.push({stage,issues});
}
function btn(name){return page.getByRole('button',{name,exact:true}).filter({visible:true}).first()}
try{
 await page.goto(h.origin);await page.getByRole('heading',{name:'Вход в DJ Desk'}).waitFor();
 for(const [w,z] of [[320,568],[667,375],[1440,900]]){await page.setViewportSize({width:w,height:z});await inspect(w+' login')}
 await page.getByLabel('Пароль').fill(h.pass);await btn('Войти').click();await page.getByRole('heading',{name:'Обзор',exact:true}).waitFor();
 for(const [key,title] of Object.entries(pages)){await open(key,title);await inspect('empty '+key);}
 const [contact,event,track,set,template]=await h.seed([
 ['contacts',{name:big.repeat(5),category:'host',telegram:'@'+('Name_'.repeat(6)),notes:big.repeat(60)}],
 ['events',{title:big.repeat(5),start_at:tomorrow,status:'confirmed',type:'wedding',fee_kopecks:99990005523,venue:big.repeat(5),address:big.repeat(10),notes:big.repeat(100)}],
 ['tracks',{title:big.repeat(7),artist:big.repeat(7),genre:big.repeat(2),musical_key:'Traktor 19',bpm:142.35,duration_seconds:315,notes:big.repeat(100)}],
 ['setlists',{name:big.repeat(7),description:big.repeat(100),genre:big.repeat(3),mood:big.repeat(3),audience:big.repeat(6)}],
 ['checklist_templates',{name:big.repeat(7)}],
 ]);
 let auth=await h.api('login','POST',{password:h.pass}), ck=auth.headers.get('set-cookie').split(';')[0];
 for(const [path,method,body] of [
 ['settings','PATCH',{brand_name:big.repeat(4),dj_name:big.repeat(4)}],
 ['events/'+event,'PATCH',{host_id:contact}],
 ['setlists/'+set+'/tracks','PUT',{track_ids:[track]}],
 ['checklist_items','POST',{template_id:template,title:big.repeat(8),category:big.repeat(3)}],
 ['event_checklists','POST',{event_id:event,template_id:template,name:big.repeat(7)}],
 ['financial_transactions','POST',{kind:'income',category:'deposit',event_id:event,amount_kopecks:9999999999,occurred_at:now,notes:big.repeat(100)}],
 ]){const r=await h.api(path,method,body,ck);if(!r.ok)throw Error(path+': '+await r.text())}
 await page.reload();await page.getByRole('heading',{name:'Настройки',exact:true}).waitFor();
 for(const [w,z] of widths){
  await page.setViewportSize({width:w,height:z});
  for(const [key,title] of Object.entries(pages)){await open(key,title);await inspect(w+' '+key);}
 }
 for(const [w,z] of [[320,568],[667,375],[1440,900]]){
  await page.setViewportSize({width:w,height:z});
  await open('events',pages.events);await btn('Календарь').click();await inspect(w+' calendar');await btn('Список').click();
  await btn(big.repeat(5)).click();await page.getByRole('dialog').waitFor();await inspect(w+' event details');
  await btn('Редактировать').click();await page.getByRole('dialog').getByRole('heading',{name:'Редактировать мероприятие'}).waitFor();await inspect(w+' event form');await btn('Отмена').click();
  await open('finance',pages.finance);await btn('Операция').click();await page.getByRole('dialog').waitFor();await inspect(w+' finance form');await btn('Отмена').click();
  await open('contacts',pages.contacts);await btn('Контакт').click();await page.getByRole('dialog').waitFor();await inspect(w+' contact form');await btn('Отмена').click();
  await open('setlists',pages.setlists);await btn('Импорт .nml').click();await page.getByRole('dialog').waitFor();
  await page.getByRole('dialog').locator('input[type=file]').setInputFiles(fileURLToPath(new URL('./fixtures/traktor-synthetic.nml',import.meta.url)));
  await page.getByRole('dialog').getByText(/2 треков/).waitFor();await inspect(w+' nml preview');
  await btn('Закрыть').click();
 }
}catch(e){console.error(String(e));console.error((await page.locator('main').innerText().catch(()=>'' )).slice(0,1000));process.exitCode=2}
finally{
 await writeFile(join(tmpdir(),'dj-responsive-report.json'),JSON.stringify({audit,failures,errors:h.errors,responseFailures},null,2));
 console.log(JSON.stringify({scenarios:audit.length,failures,errors:h.errors,responseFailures},null,2));
 if(failures.length||h.errors.length||responseFailures.length)process.exitCode=1;
 await h.browser.close();
}
