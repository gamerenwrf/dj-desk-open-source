import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {splitBackup,restoreConfirm} from '../src/backup-format.ts';
import {readFile} from 'node:fs/promises';
const local = createRequire(process.cwd()+'/package.json');
const {Miniflare,convertV4MiniflareOptions} = local('miniflare');
const pass='test-only-large-restore';
const mfs=[];
async function db(){
 const mf=new Miniflare(convertV4MiniflareOptions({modules:true, scriptPath:process.cwd()+'/dist/_worker.js', compatibilityDate:'2026-12-01', bindings:{DJ_PASSWORD:pass,DJ_SESSION_SECRET:'test-only-large-restore-signing-secret'}, d1Databases:{DB:crypto.randomUUID()}, d1Persist:false}));
 mfs.push(mf);
 const d1 = await mf.getD1Database('DB');
 for(const name of ['0001_initial.sql','0002_initial_display_timezone.sql','0003_staged_restore.sql','0004_login_rate_limit.sql']){
   let sql;try{sql=await readFile('migrations/'+name,'utf8')}catch{continue}
   await d1.batch(sql.replace(/^--.*$/gm,'').split(';').map(x=>x.trim()).filter(Boolean).map(x=>d1.prepare(x)));
 }
 let cookie='';const origin='http://localhost:8788';
 const call=async(path,p)=>mf.dispatchFetch(origin+'/api/'+path,{method:p?'POST':'GET',headers:{Origin:origin,Cookie:cookie,'Content-Type':'application/json'},body:p?JSON.stringify(p):undefined});
 const res=await call('login',{password:pass});
 if(!res.ok)throw Error(await res.text());cookie=res.headers.get('set-cookie').split(';')[0];
 return call;
}
try{
 const from=await db(),to=await db();
 const id=i=>'nmlt-'+i.toString(16).padStart(40,'0');
 for(let i=0;i<8000;i+=100){
  const tracks=Array.from({length:100},(_,j)=>({id:id(i+j),title:'Ремикс для танцпола '+(i+j),artist:'Исполнитель '+((i+j)%240),genre:'Танцевальная музыка',bpm:125,musical_key:'8A',duration_seconds:190+(i+j)%60}));
  const r=await from('import/nml-tracks',{tracks});if(!r.ok)throw Error(await r.text());
 }
 for(let s=0;s<48;s++){
  const r=await from('import/nml-set',{id:'nmls-'+s.toString(16).padStart(40,'0'),name:'Плейлист '+s,track_ids:Array.from({length:300},(_,j)=>id((s*61+j*7)%8000))});if(!r.ok)throw Error(await r.text());
 }
 const r=await from('backup');const raw=await r.text();if(!r.ok)throw Error(raw);const backup=JSON.parse(raw);
 console.log(JSON.stringify({bytes:Buffer.byteLength(raw),tracks:backup.data.tracks.length,links:backup.data.setlist_tracks.length}));
 const parts=splitBackup(backup);
 async function restored(path,body) {
  const res=await to('restore/'+path,body);
  assert.ok(res.ok, path+' '+res.status+' '+await res.clone().text());
  return res.json();
 }
 const {id:job}=await restored('start',{confirm:restoreConfirm,version:1,settings:backup.data.settings,parts:parts.length});
 for(let i=0;i<parts.length;i+=3)await Promise.all(parts.slice(i,i+3).map(part=>restored('part',{id:job,...part})));
 await restored('finish',{id:job,confirm:restoreConfirm});
 const after=await (await to('data')).json();
 for(const name of ['tracks','setlists','setlist_tracks']) assert.deepEqual(after[name], backup.data[name]);
 assert.equal(after.tracks.length,8000);
 assert.equal(after.setlists.length,48);
 assert.equal(after.setlist_tracks.length,14400);
 assert.equal(after.activity_log.filter(x=>x.action==='restored').length,1);
 console.log('PASS workerd/D1: '+parts.length+' parts, all rows and playlist positions match');
}finally{await Promise.all(mfs.map(m=>m.dispose()));}
