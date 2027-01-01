import assert from 'node:assert/strict';
const origin=process.env.DJ_LOCAL_ORIGIN;
const password=process.env.DJ_LOCAL_PASSWORD;
if(!origin||!/^(http:\/\/127\.0\.0\.1:\d+|http:\/\/localhost:\d+)$/.test(origin)||!password)throw Error('Use an isolated local Pages process and DJ_LOCAL_PASSWORD.');
let cookie='';
async function req(path,method='GET',body) {
  const r=await fetch(origin+'/api/'+path,{method,headers:{...(cookie?{Cookie:cookie}:{}),...(method==='GET'?{}:{Origin:origin,'Content-Type':'application/json'})},body:body===undefined?undefined:JSON.stringify(body)});
  return {status:r.status,payload:await r.json(),headers:r.headers};
}
assert.equal((await req('data')).status,401);
const login=await req('login','POST',{password});assert.equal(login.status,200);cookie=login.headers.get('set-cookie').split(';')[0];
assert.deepEqual((await req('data')).payload.events,[]);
const now=new Date().toISOString();
const ev=await req('events','POST',{title:'Синтетическое событие',type:'wedding',fee_kopecks:80000,start_at:now});
assert.equal(ev.status,201,JSON.stringify(ev.payload));
const tx={kind:'income',category:'deposit',amount_kopecks:20000,occurred_at:now,idempotency_key:'pages-smoke',event_id:ev.payload.id};
const first=await req('financial_transactions','POST',tx);assert.equal(first.status,201,JSON.stringify(first.payload));
assert.equal((await req('financial_transactions','POST',tx)).status,200);
const data=(await req('data')).payload;assert.equal(data.events[0].due_kopecks,60000);
assert.equal(data.financial_transactions.length,1);
const backup=(await req('backup')).payload;
assert.equal((await req('restore','POST',{backup,confirm:'ВОССТАНОВИТЬ'})).status,200);
assert.equal((await req('events/'+ev.payload.id,'DELETE',{})).status,400);
assert.equal((await req('events/'+ev.payload.id,'DELETE',{confirm:true})).status,200);
assert.equal((await req('data')).payload.financial_transactions[0].event_id,null);
const id1='nmlt-'+'1'.repeat(40),id2='nmlt-'+'2'.repeat(40),nid='nmls-'+'3'.repeat(40);
const tracks=[{id:id1,title:'Песня',artist:'Тест'},{id:id2,title:'Финал',artist:'Тест'}];
assert.equal((await req('import/nml-tracks','POST',{tracks})).payload.inserted,2);
assert.equal((await req('import/nml-tracks','POST',{tracks})).payload.inserted,0);
assert.equal((await req('import/nml-set','POST',{id:nid,name:'Плейлист',track_ids:[id2,id1]})).status,201);
assert.equal((await req('import/nml-set','POST',{id:nid,name:'Плейлист',track_ids:[id1,id2]})).status,200);
assert.deepEqual((await req('data')).payload.setlist_tracks.map(r=>r.track_id),[id2,id1]);

console.log('PASS actual Pages/workerd + isolated D1: auth, CRUD, idempotency, ledger preservation, JSON restore');
