import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {DatabaseSync} from 'node:sqlite';
import worker from '../worker/index.ts';
import {splitBackup,restoreConfirm} from '../src/backup-format.ts';
function harness(){
 const db=new DatabaseSync(':memory:');
 db.exec('PRAGMA foreign_keys=ON;');
 for(const f of ['0001_initial','0002_initial_display_timezone','0003_staged_restore','0004_login_rate_limit']) db.exec(fs.readFileSync(new URL('../migrations/'+f+'.sql',import.meta.url),'utf8'));
 const sql={
   prepare(statement){return {bind(...args){const s=db.prepare(statement); return {run:()=>{const r=s.run(...args);return {meta:r}},first:()=>s.get(...args)??null,all:()=>({results:s.all(...args),meta:{changes:0}}),batch:()=>s.columns().length?{results:s.all(...args),meta:{changes:0}}:{meta:s.run(...args),results:[]}};}};},
   async batch(stmts){db.exec('BEGIN');try{const out=stmts.map(s=>s.batch());db.exec('COMMIT');return out;}catch(e){db.exec('ROLLBACK');throw e;}}
 };
 const env={DB:sql,ASSETS:{fetch:async()=>new Response('HTML')},DJ_PASSWORD:'test-only-key-for-integration',DJ_SESSION_SECRET:'test-only-signing-secret-for-integration'};
 let cookie='';
 const origin='https://desk.example';
 async function api(path,method='GET',data,headers={}){
  return worker.fetch(new Request(origin+'/api/'+path,{method,headers:{...(data===undefined?{}:{'content-type':'application/json'}),...(method==='GET'?{}:{Origin:origin}),...(cookie?{Cookie:cookie}:{}),...headers},body:data===undefined?undefined:JSON.stringify(data)}),env);
 }
 async function login(){const r=await api('login','POST',{password:env.DJ_PASSWORD});assert.equal(r.status,200);cookie=r.headers.get('set-cookie').split(';')[0];return r;}
 return {api,login,db,env};
}
async function created(r){assert.equal(r.status,201,await r.clone().text());return (await r.json()).id;}
const time='2027-01-03T15:00:00.000Z';
test('закрытый API, пароль, защитный cookie, запрет CSRF и подделки',async()=>{
 const h=harness();
 assert.equal((await h.api('data')).status,401);
 assert.equal((await h.api('login','POST',{password:'wrong'})).status,401);
 assert.equal((await h.api('login','POST',{password:h.env.DJ_PASSWORD},{Origin:'https://other.example'})).status,403);
 const r=await h.login();assert.match(r.headers.get('set-cookie'),/__Host-dj_session=.*HttpOnly.*SameSite=Strict.*Secure/);
 assert.equal((await h.api('data','GET',undefined,{Cookie:'__Host-dj_session=bad.token'})).status,401);
 assert.deepEqual(await (await h.api('session')).json(),{authenticated:true});
 assert.match((await h.api('logout','POST',{})).headers.get('set-cookie'),/Max-Age=0/);
});
test('события, контакты, расчёт оплаты и удаление без потери истории',async()=>{
 const h=harness();await h.login();
 let snapshot=await (await h.api('data')).json();assert.deepEqual(snapshot.events,[]);
 const client=await created(await h.api('contacts','POST',{name:'Тестовый контакт',category:'client'}));
 const event=await created(await h.api('events','POST',{title:'Свадьба',type:'wedding',fee_kopecks:500000,start_at:time,client_id:client}));
 assert.equal((await h.api('events/'+event,'PATCH',{end_at:'2027-01-02T00:00:00.000Z'})).status,400);
 assert.equal((await h.api('events/'+event,'PATCH',{title:'Свадьба — обновлено'})).status,200);
 const tx={event_id:event,kind:'income',category:'deposit',amount_kopecks:120000,occurred_at:time,idempotency_key:'deposit-key'};
 const txid=await created(await h.api('financial_transactions','POST',tx));
 const repeat=await h.api('financial_transactions','POST',tx);assert.equal(repeat.status,200);assert.equal((await repeat.json()).id,txid);
 assert.equal((await h.api('financial_transactions','POST',{...tx,amount_kopecks:999})).status,409);
 await created(await h.api('financial_transactions','POST',{...tx,category:'extra',amount_kopecks:9000,idempotency_key:'extra-key'}));
 snapshot=await (await h.api('data')).json();
 assert.equal(snapshot.events[0].due_kopecks,380000);assert.equal(snapshot.events[0].payment_status,'deposit');
 assert.equal(snapshot.event_contacts[0].contact_id,client);
 assert.equal(snapshot.financial_transactions.length,2);
 assert.equal((await h.api('events/'+event,'DELETE',{})).status,400);
 assert.equal((await h.api('events/'+event,'DELETE',{confirm:true})).status,200);
 snapshot=await (await h.api('data')).json();assert.deepEqual(snapshot.events,[]);
 assert.equal(snapshot.financial_transactions.length,2);assert.equal(snapshot.financial_transactions[1].event_id,null);
});
test('сет, независимый чек-лист, атомарное восстановление без перезаписи',async()=>{
 const h=harness();await h.login();
 const event=await created(await h.api('events','POST',{title:'Событие',type:'other',start_at:time}));
 const a=await created(await h.api('tracks','POST',{title:'Первый',artist:'Автор'}));
 const b=await created(await h.api('tracks','POST',{title:'Второй',artist:'Автор'}));
 const set=await created(await h.api('setlists','POST',{name:'Два трека'}));
 assert.equal((await h.api('setlists/'+set+'/tracks','PUT',{track_ids:[b,a]})).status,200);
 assert.equal((await h.api('setlists/'+set+'/tracks','PUT',{track_ids:[a,a]})).status,400);
 assert.equal((await h.api('setlists/'+set+'/tracks','PUT',{track_ids:[a,'missing']})).status,409);
 const t=await created(await h.api('checklist_templates','POST',{name:'Кабели'}));
 await created(await h.api('checklist_items','POST',{template_id:t,title:'Кабель'}));
 const list=await created(await h.api('event_checklists','POST',{event_id:event,template_id:t,name:'Проверка'}));
 const old=await (await h.api('data')).json();assert.deepEqual(old.setlist_tracks.map(x=>x.track_id),[b,a]);
 const clone=old.checklist_items.find(x=>x.event_checklist_id===list);assert.ok(clone);
 assert.equal((await h.api('checklist_items/'+clone.id,'PATCH',{completed_at:time})).status,200);
 const backup=await (await h.api('backup')).json();
 const fresh=harness();await fresh.login();
 const invalid=structuredClone(backup);invalid.data.setlist_tracks[0].track_id='missing';
 assert.equal((await fresh.api('restore','POST',{confirm:'ВОССТАНОВИТЬ',backup:invalid})).status,409);
 assert.deepEqual((await (await fresh.api('data')).json()).events,[]);
 assert.equal((await fresh.api('restore','POST',{confirm:'ВОССТАНОВИТЬ',backup})).status,200);
 await fresh.api('events/'+event,'PATCH',{title:'Новое название'});
 assert.equal((await fresh.api('restore','POST',{confirm:'ВОССТАНОВИТЬ',backup})).status,200);
 const data=await (await fresh.api('data')).json();
 assert.equal(data.events[0].title,'Новое название');assert.equal(data.checklist_items.find(x=>x.id===clone.id).completed_at,time);assert.equal(data.checklist_items.find(x=>x.template_id===t).completed_at,null);
});
test('NML routes are authenticated, bounded, and repeat safely without changing set order',async()=>{
 const h=harness();
 const t1='nmlt-'+'1'.repeat(40),t2='nmlt-'+'2'.repeat(40),set='nmls-'+'3'.repeat(40);
 const tracks=[{id:t1,title:'Первый',artist:'Автор'},{id:t2,title:'Финал',artist:'Автор'}];
 assert.equal((await h.api('import/nml-tracks','POST',{tracks})).status,401);
 await h.login();
 assert.equal((await h.api('import/nml-tracks','POST',{tracks:[...tracks,tracks[0]]})).status,400);
 assert.equal((await h.api('import/nml-tracks','POST',{tracks:[{...tracks[0],file_path:'private'}]})).status,400);
 assert.equal((await (await h.api('import/nml-tracks','POST',{tracks})).json()).inserted,2);
 assert.equal((await (await h.api('import/nml-tracks','POST',{tracks})).json()).inserted,0);
 assert.equal((await h.api('import/nml-set','POST',{id:set,name:'Сет',track_ids:[t2,'missing']})).status,409);
 assert.equal((await h.api('import/nml-set','POST',{id:set,name:'Сет',track_ids:[t2,t1]})).status,201);
 assert.equal((await h.api('import/nml-set','POST',{id:set,name:'Сет',track_ids:[t1,t2]})).status,200);
 const snapshot=await (await h.api('data')).json();
 assert.equal(snapshot.setlists.length,1);assert.deepEqual(snapshot.setlist_tracks.map(x=>x.track_id),[t2,t1]);
});

test('staged restore: protected, complete-only, retryable, and atomic on FK failure',async()=>{
 const source=harness();await source.login();
 const track=await created(await source.api('tracks','POST',{title:'Первый',artist:'Автор'}));
 const set=await created(await source.api('setlists','POST',{name:'Сет'}));
 await source.api('setlists/'+set+'/tracks','PUT',{track_ids:[track]});
 const backup=await (await source.api('backup')).json(), parts=splitBackup(backup);
 const target=harness();
 const start={confirm:restoreConfirm,version:1,parts:parts.length,settings:backup.data.settings};
 assert.equal((await target.api('restore/start','POST',start)).status,401);
 await target.login();
 assert.equal((await target.api('restore/start','POST',{...start,confirm:'нет'})).status,400);
 async function begin(){
  const response=await target.api('restore/start','POST',start);
  assert.equal(response.status,201,await response.clone().text());
  return (await response.json()).id;
 }
 const status=(route,b)=>target.api('restore/'+route,'POST',b).then(r=>r.status);
 let id=await begin();
 assert.equal(await status('finish',{id, confirm:restoreConfirm}),409);
 assert.equal(await status('part',{id,...parts[0],seq:parts.length}),409);
 assert.equal(await status('part',{id,...parts[0],target:'settings'}),400);
 assert.equal(await status('part',{id,...parts[0]}),200);
 assert.equal(await status('part',{id,...parts[0]}),200);
 assert.equal(await status('part',{id,...parts[0],rows:[{...parts[0].rows[0],title:'Другое'}]}),409);
 for(const part of parts.slice(1))assert.equal(await status('part',{id,...part,...(part.target==='setlist_tracks'?{rows:[{...part.rows[0],track_id:'missing'}]}:{})}),200);
 assert.equal(await status('finish',{id, confirm:restoreConfirm}),409);
 assert.equal(target.db.prepare('SELECT COUNT(*) AS n FROM tracks').get().n,0);
 assert.equal(target.db.prepare('SELECT COUNT(*) AS n FROM activity_log').get().n,0);
 assert.equal(await status('cancel',{id}),200);
 assert.equal(target.db.prepare('SELECT COUNT(*) AS n FROM restore_parts').get().n,0);
 id=await begin();
 for(const part of parts)assert.equal(await status('part',{id,...part}),200);
 assert.equal(await status('finish',{id, confirm:restoreConfirm}),200);
 assert.equal(await status('finish',{id, confirm:restoreConfirm}),200);
 assert.equal(target.db.prepare('SELECT COUNT(*) AS n FROM activity_log').get().n,1);
 assert.equal(target.db.prepare('SELECT COUNT(*) AS n FROM restore_parts').get().n,0);
 assert.equal(target.db.prepare('SELECT track_id FROM setlist_tracks').get().track_id,track);
 await target.api('tracks/'+track,'PATCH',{title:'Новое название'});
 id=await begin();
 for(const part of parts)assert.equal(await status('part',{id,...part}),200);
 assert.equal(await status('finish',{id, confirm:restoreConfirm}),200);
 assert.equal(target.db.prepare('SELECT title FROM tracks').get().title,'Новое название');
 id=await begin();
 target.db.prepare('UPDATE restore_jobs SET expires_ms=0 WHERE id=?').run(id);
 assert.equal(await status('finish',{id, confirm:restoreConfirm}),409);
 await begin();
 assert.equal(target.db.prepare('SELECT count(*) AS n FROM restore_jobs WHERE id=?').get(id).n,0);
});

test('document permits same-origin requests without leaking cross-origin referrers', async () => {
 const h=harness();
 const document=await worker.fetch(new Request('https://desk.example/'),h.env);
 assert.equal(document.headers.get('Referrer-Policy'),'same-origin');
 assert.equal((await h.api('login','POST',{password:h.env.DJ_PASSWORD},{Origin:'null'})).status,403);
 assert.equal((await h.api('login','POST',{password:h.env.DJ_PASSWORD},{'Sec-Fetch-Site':'cross-site'})).status,403);
 await h.login();
});

test('synthetic demo seed is compatible with current schema and owner-only API', async () => {
 const h=harness();
 h.db.exec(fs.readFileSync(new URL('../demo/seed.sql',import.meta.url),'utf8'));
 assert.equal((await h.api('data')).status,401);
 await h.login();
 const snapshot=await (await h.api('data')).json();
 assert.equal(snapshot.settings.brand_name,'DJ DESK DEMO');
 assert.equal(snapshot.events.length,2);
 assert.equal(snapshot.events.find(e=>e.id==='demo-gig-1').due_kopecks,800000);
 assert.equal(snapshot.events.find(e=>e.id==='demo-gig-2').payment_status,'paid');
 assert.deepEqual(snapshot.setlist_tracks.map(r=>r.track_id),['demo-track-1','demo-track-2']);
 assert.equal(snapshot.contacts[0].phone,'');
});

test('login is rate-limited per source, with bounded retry and no IP export',async()=>{
 const h=harness();
 const source={'CF-Connecting-IP':'192.0.2.10'};
 for(let i=0;i<8;i++)assert.equal((await h.api('login','POST',{password:'wrong'},source)).status,401);
 const blocked=await h.api('login','POST',{password:h.env.DJ_PASSWORD},source);
 assert.equal(blocked.status,429);
 assert.ok(Number(blocked.headers.get('Retry-After'))>=1&&Number(blocked.headers.get('Retry-After'))<=600);
 assert.equal(blocked.headers.get('set-cookie'),null);
 const row=h.db.prepare('SELECT * FROM login_rate_limits').get();
 assert.equal(row.attempts,8);assert.match(row.bucket,/^[a-f0-9]{64}$/);assert.notEqual(row.bucket,source['CF-Connecting-IP']);
 await h.login();
 const backup=await (await h.api('backup')).json();
 assert.equal(Object.hasOwn(backup.data,'login_rate_limits'),false);
 h.db.prepare('UPDATE login_rate_limits SET window_start=window_start-600').run();
 assert.equal((await h.api('login','POST',{password:h.env.DJ_PASSWORD},source)).status,200);
 assert.equal(h.db.prepare('SELECT count(*) AS n FROM login_rate_limits').get().n,1);
});
test('distributed guessing is capped; rejected attempts do not create extra rows',async()=>{
 const h=harness();
 for(let i=0;i<15;i++){
   for(let j=0;j<8;j++)assert.equal((await h.api('login','POST',{password:'wrong'},{'CF-Connecting-IP':'192.0.2.'+(i+1)})).status,401);
 }
 const blocked=await h.api('login','POST',{password:'wrong'},{'CF-Connecting-IP':'192.0.2.99'});
 assert.equal(blocked.status,429);
 assert.equal(h.db.prepare('SELECT SUM(attempts) AS n FROM login_rate_limits').get().n,120);
 assert.equal(h.db.prepare('SELECT count(*) AS n FROM login_rate_limits').get().n,15);
});
test('generated access-token verifier takes precedence and malformed verifier fails closed',async()=>{
 const h=harness();
 const token=crypto.randomUUID()+crypto.randomUUID();
 h.env.DJ_PASSWORD_SHA256=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(token))),b=>b.toString(16).padStart(2,'0')).join('');
 assert.equal((await h.api('login','POST',{password:h.env.DJ_PASSWORD})).status,401);
 assert.equal((await h.api('login','POST',{password:token})).status,200);
 h.env.DJ_PASSWORD_SHA256='malformed';
 assert.equal((await h.api('login','POST',{password:token})).status,503);
});
test('unexpected write fields are rejected, SQL payloads stay data, and CORS is not open',async()=>{
 const h=harness();await h.login();
 const body={title:"test'); DROP TABLE events; --",type:'other',start_at:time};
 const r=await h.api('events','POST',body);
 assert.equal(r.status,201);
 const id=(await r.json()).id;
 const invalid=await h.api('events/'+id,'PATCH',{id:'unexpected',title:'bad'});
 assert.equal(invalid.status,400);
 assert.equal((await invalid.json()).error,'Неизвестное поле запроса');
 const snapshot=await (await h.api('data')).json();
 assert.equal(snapshot.events[0].title,body.title);
 assert.equal(r.headers.get('Access-Control-Allow-Origin'),null);
 assert.equal((await h.api('logout','POST',{}, {Origin:'https://other.example'})).status,403);
 assert.equal((await h.api('events','POST',{...body,owner:'unexpected'})).status,400);
});
