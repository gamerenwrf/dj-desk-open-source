/// <reference types="@cloudflare/workers-types" />
import {configured,checkPassword,cookieValue,isSignedIn,signSession,type Secrets} from './auth.ts';
import { loginAttempt } from './rate-limit.ts';
import {backupTables,backupMaxParts,backupPartRows,restoreConfirm,type BackupTable} from '../src/backup-format.ts';
import {crosscheck,InputError,isObj,normalize,sqlId,specs,tables,type Row,type Table} from './validation.ts';

interface Env extends Secrets { DB:D1Database; ASSETS:Fetcher; }
const readHeaders={'Cache-Control':'no-store','X-Content-Type-Options':'nosniff','X-Frame-Options':'DENY','Referrer-Policy':'no-referrer'};
function json(value:unknown,status=200,headers:Record<string,string>={}){return Response.json(value,{status,headers:{...readHeaders,...headers}});}
class ApiError extends Error{constructor(public status:number,message:string){super(message);}}
const rejects=(status:number,message:string):never=>{throw new ApiError(status,message);};
const now=()=>new Date().toISOString();
const keysOnly=(b:Record<string,unknown>,allowed:string[])=>{if(Object.keys(b).some(k=>!allowed.includes(k)))rejects(400,'Неизвестное поле запроса');};
const tableOf=(s:string):Table=>Object.hasOwn(specs,s)?s as Table:rejects(404,'Раздел не найден');
const props=(r:Row)=>Object.values(r);
const q=(env:Env,sql:string,...args:unknown[])=>env.DB.prepare(sql).bind(...args);
const find=(env:Env,table:Table,id:string|number)=>q(env,'SELECT * FROM '+table+' WHERE id=?',id).first<Row>();
const add=(env:Env,table:string,row:Row)=>q(env,'INSERT INTO '+table+' ('+Object.keys(row).join(',')+') VALUES ('+Object.keys(row).map(()=>'?').join(',')+')',...props(row));
const change=(env:Env,table:Table,id:string|number,row:Row)=>q(env,'UPDATE '+table+' SET '+Object.keys(row).map(k=>k+'=?').join(',')+' WHERE id=?',...props(row),id);
const activityMoney:Record<string,string>={fee:'Гонорар',deposit:'Предоплата',extra:'Дополнительная выплата',other_income:'Поступление',transport:'Транспорт',equipment_rental:'Аренда оборудования',equipment_purchase:'Покупка оборудования',repair:'Ремонт',music_software:'Музыка и ПО',other_expense:'Расход'};
const activity=(env:Env,table:string,id:string|null,action:string,row:Row={})=>add(env,'activity_log',{id:crypto.randomUUID(),entity_type:table,entity_id:id,action,label:String(row.title??row.name??row.brand_name??activityMoney[String(row.category)]??'').slice(0,200),created_at:now()});
const ordering:Record<string,string>={events:'start_at',contacts:'name',financial_transactions:'occurred_at DESC',tracks:'artist,title',setlists:'name',event_checklists:'created_at DESC',checklist_items:'position,id',checklist_templates:'name',setlist_tracks:'position',activity_log:'created_at DESC'};
const relations=['event_contacts','setlist_tracks','activity_log'];
async function body(req:Request,max=96_000):Promise<Record<string,unknown>>{
  if(!/^application\/json(?:\s*;|$)/i.test(req.headers.get('Content-Type')??''))return rejects(415,'Ожидается JSON');
  if(Number(req.headers.get('Content-Length')??0)>max)return rejects(413,'Файл или запрос слишком большой');
  const reader=req.body?.getReader();
  if(!reader)return rejects(400,'Пустой запрос');
  let size=0;let raw='';const dec=new TextDecoder('utf-8',{fatal:true,ignoreBOM:false});
  while(true){const {done,value}=await reader.read();if(done)break;size+=value.length;
    if(size>max){await reader.cancel();return rejects(413,'Файл или запрос слишком большой');}
    try{raw+=dec.decode(value,{stream:true});}catch{await reader.cancel();return rejects(400,'Некорректная кодировка JSON');}
  }
  let parsed:unknown;try{parsed=JSON.parse(raw+dec.decode());}catch{return rejects(400,'Некорректный JSON');}
  return isObj(parsed)?parsed:rejects(400,'Ожидается объект JSON');
}
async function data(env:Env,backup=false){
  const keys=[...tables,...relations];
  const result=await env.DB.batch<Row>(keys.map(t=>q(env,'SELECT * FROM '+t+(ordering[t]?' ORDER BY '+ordering[t]:'')+(t==='activity_log'?' LIMIT 100':''))));
  const snapshot=Object.fromEntries(keys.map((t,i)=>[t,result[i].results])) as Record<string,Row[]>;
  const settings=snapshot.settings[0];
  if(backup)return {...snapshot,settings};
  const payments=new Map<string,{sum:number,fee:boolean}>();
  for(const tx of snapshot.financial_transactions){
    if(tx.kind!=='income'||!tx.event_id||!['fee','deposit'].includes(String(tx.category)))continue;
    const k=String(tx.event_id), p=payments.get(k)??{sum:0,fee:false};
    p.sum+=Number(tx.amount_kopecks);p.fee ||= tx.category==='fee';payments.set(k,p);
  }
  const events=snapshot.events.map(ev=>{
    const p=payments.get(String(ev.id))??{sum:0,fee:false};const fee=Number(ev.fee_kopecks);
    return {...ev,paid_kopecks:p.sum,due_kopecks:ev.status==='cancelled'?0:Math.max(0,fee-p.sum),payment_status: fee===0||p.sum>=fee?'paid':p.sum===0?'unpaid':p.fee?'partial':'deposit'};
  });
  return {...snapshot,settings,events};
}
async function save(req:Request,env:Env,t:Table,id?:string) {
  const b=await body(req);
  if(t==='settings'){
    const row=normalize(t,b,false);row.updated_at=now();
    await env.DB.batch([change(env,t,1,row),activity(env,t,null,'updated',row)]);
    return json({ok:true});
  }
  const before=id?await find(env,t,id):null;
  if(id&&!before)return rejects(404,'Запись не найдена');
  const row=normalize(t,b,!id,t==='events'?['client_id','host_id']:[]);
  if(t==='financial_transactions'&&id&&Object.hasOwn(row,'idempotency_key')) return rejects(400,'Ключ операции нельзя изменить');
  crosscheck(t,{...before,...row},Boolean(before?.event_id===null&&t==='financial_transactions'&&!Object.hasOwn(row,'event_id')&&!Object.hasOwn(row,'category')));
  if(t==='financial_transactions'&&!id&&row.idempotency_key){
    const old=await q(env,'SELECT * FROM financial_transactions WHERE idempotency_key=?',row.idempotency_key).first<Row>();
    if(old){
      if(props(row).length&&Object.entries(row).some(([k,v])=>old[k]!==v))return rejects(409,'Ключ уже использован для другой операции');
      return json({id:old.id});
    }
  }
  const key=id??crypto.randomUUID();
  if(t!=='checklist_items'){
    row.updated_at=now();
    if(!id)row.created_at=row.updated_at;
  }
  const commands:D1PreparedStatement[]=[];
  if(!id)commands.push(add(env,t,{id:key,...row}));
  else if(Object.keys(row).length)commands.push(change(env,t,key,row));
  if(t==='events')for(const [field,role] of [['client_id','client'],['host_id','host']]){
    if(!Object.hasOwn(b,field))continue;
    const contact=b[field]===null||b[field]===''?null:sqlId(b[field]);
    commands.push(q(env,'DELETE FROM event_contacts WHERE event_id=? AND role=?',key,role));
    if(contact)commands.push(add(env,'event_contacts',{event_id:key,contact_id:contact,role}));
  }
  if(t==='event_checklists'&&!id&&row.template_id){
    commands.push(q(env,'INSERT INTO checklist_items (id,event_checklist_id,category,title,position) SELECT lower(hex(randomblob(16))), ?, category,title,position FROM checklist_items WHERE template_id=?',key,row.template_id));
  }
  commands.push(activity(env,t,key,id?'updated':'created',{...before,...row}));
  await env.DB.batch(commands);
  return json({id:key},id?200:201);
}
async function erase(req:Request,env:Env,t:Table,id:string){
  const b=await body(req);
  keysOnly(b,['confirm']);
  if(b.confirm!==true)return rejects(400,'Подтверди удаление');
  const old=await find(env,t,id);
  if(!old)return rejects(404,'Запись не найдена');
  await env.DB.batch([q(env,'DELETE FROM '+t+' WHERE id=?',id),activity(env,t,id,'deleted',old)]);
  return json({ok:true});
}
async function orderTracks(req:Request,env:Env,id:string){
  const b=await body(req);keysOnly(b,['track_ids']);const raw=b.track_ids;
  if(!Array.isArray(raw)||raw.length>1000)return rejects(400,'Недопустимый список треков');
  const ids=raw.map(sqlId);
  if(new Set(ids).size!==ids.length)return rejects(400,'Треки дублируются');
  const old=await find(env,'setlists',id);
  if(!old)return rejects(404,'Подборка не найдена');
  await env.DB.batch([
    q(env,'DELETE FROM setlist_tracks WHERE setlist_id=?',id),
    q(env,'INSERT INTO setlist_tracks(setlist_id,track_id,position) SELECT ?, value, CAST(key AS INTEGER) FROM json_each(?)',id,JSON.stringify(ids)),
    change(env,'setlists',id,{updated_at:now()}),
    activity(env,'setlists',id,'updated',old),
  ]);
  return json({ok:true});
}
const emptyProfile='NOT EXISTS (SELECT 1 FROM activity_log) AND NOT EXISTS (SELECT 1 FROM events) AND NOT EXISTS (SELECT 1 FROM contacts) AND NOT EXISTS (SELECT 1 FROM tracks) AND NOT EXISTS (SELECT 1 FROM setlists) AND NOT EXISTS (SELECT 1 FROM financial_transactions) AND NOT EXISTS (SELECT 1 FROM checklist_templates)';
const extract=(key:string,record='value')=>"json_extract("+record+",'$."+key+"')";
function merge(env:Env,table:string,rows:Row[]){
  const cols=Object.keys(rows[0]);
  return q(env,'INSERT INTO '+table+' ('+cols.join(',')+') SELECT '+cols.map(c=>extract(c)).join(',')+' FROM json_each(?) WHERE 1 ON CONFLICT DO NOTHING',JSON.stringify(rows));
}
function restoreProfile(raw:unknown) {
  if(!isObj(raw))return rejects(400,'Некорректный профиль в копии');
  return normalize('settings',raw,false,['id','updated_at']);
}
function restoreRow(table:BackupTable,r:unknown):Row {
  if(!isObj(r))throw new InputError('Неверная запись в копии');
  if(table==='event_contacts'){
    if(!['client','host','other'].includes(String(r.role)))throw new InputError('Некорректная роль');
    return {event_id:sqlId(r.event_id),contact_id:sqlId(r.contact_id),role:String(r.role)};
  }
  if(table==='setlist_tracks'){
    const pos=r.position;
    if(typeof pos!=='number'||!Number.isSafeInteger(pos)||pos<0||pos>=1000)throw new InputError('Некорректный порядок треков');
    return {setlist_id:sqlId(r.setlist_id),track_id:sqlId(r.track_id),position:pos};
  }
  const row=normalize(table,r,true,['id','created_at','updated_at']);
  crosscheck(table,row,true);
  const id=sqlId(r.id);
  if(table!=='checklist_items'){
    for(const k of ['created_at','updated_at']){
      const value=r[k];
      if(typeof value!=='string'||!/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/.test(value))throw new InputError('Некорректная дата в копии');
      row[k]=value;
    }
  }
  return {id,...row};
}
function tableColumns(table:BackupTable):string[] {
  if(table==='event_contacts')return ['event_id','contact_id','role'];
  if(table==='setlist_tracks')return ['setlist_id','track_id','position'];
  return ['id',...Object.keys(specs[table].fields),...(table==='checklist_items'?[]:['created_at','updated_at'])];
}
async function restore(req:Request,env:Env){
  const b=await body(req,1_000_000);
  keysOnly(b,['confirm','backup']);
  if(b.confirm!==restoreConfirm||!isObj(b.backup)||b.backup.version!==1||!isObj(b.backup.data))return rejects(400,'Неверный формат или нет подтверждения');
  const raw=b.backup.data, ops:D1PreparedStatement[]=[];
  const profile=restoreProfile(raw.settings);
  if(Object.keys(profile).length){
    profile.updated_at=now();
    ops.push(q(env,'UPDATE settings SET '+Object.keys(profile).map(k=>k+'=?').join(',')+' WHERE id=1 AND '+emptyProfile,...props(profile)));
  }
  for(const table of backupTables){
    const source=raw[table];
    if(!Array.isArray(source)||source.length>12_000)return rejects(400,'Некорректная таблица в копии');
    const rows=source.map(r=>restoreRow(table,r));
    if(rows.length)ops.push(merge(env,table,rows));
  }
  ops.push(activity(env,'backup',null,'restored'));
  const out=await env.DB.batch(ops);
  return json({ok:true,inserted:out.slice(0,-1).reduce((n,r)=>n+(r.meta.changes??0),0)});
}
const idForRestore=(id:unknown)=>
  typeof id==='string'&&/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(id)?id:rejects(400,'Некорректный номер восстановления');
type RestoreJob={parts:number;profile:string;finished:number};
const ready='EXISTS (SELECT 1 FROM restore_jobs j WHERE j.id=? AND j.finished=0 AND j.expires_ms>? AND j.parts=(SELECT COUNT(*) FROM restore_parts WHERE job_id=j.id))';
async function restoreMany(req:Request,env:Env,step:string){
  const b=await body(req), stamp=Date.now();
  if(step==='start'){
    keysOnly(b,['confirm','version','parts','settings']);
    if(b.confirm!==restoreConfirm||b.version!==1||typeof b.parts!=='number'||!Number.isSafeInteger(b.parts)||b.parts<0||b.parts>backupMaxParts)return rejects(400,'Неверный формат или нет подтверждения');
    const profile=JSON.stringify(restoreProfile(b.settings)), id=crypto.randomUUID();
    await env.DB.batch([
      q(env,'DELETE FROM restore_jobs WHERE expires_ms<=?',stamp),
      q(env,'INSERT INTO restore_jobs(id,expires_ms,parts,profile) SELECT ?,?,?,? WHERE (SELECT COUNT(*) FROM restore_jobs WHERE finished=0)<2',id,stamp+60*60*1000,b.parts,profile),
    ]).then(out=>{if(!out[1].meta.changes)rejects(409,'Дождись завершения другого восстановления.');});
    return json({id},201);
  }
  const id=idForRestore(b.id);
  if(step==='cancel'){
    keysOnly(b,['id']);
    await env.DB.batch([q(env,'DELETE FROM restore_jobs WHERE id=? AND finished=0',id)]);
    return json({ok:true});
  }
  if(step==='part'){
    keysOnly(b,['id','seq','target','rows']);
    const {seq,target,rows}=b;
    if(typeof seq!=='number'||!Number.isSafeInteger(seq)||seq<0||seq>=backupMaxParts||!backupTables.includes(target as BackupTable)||!Array.isArray(rows)||!rows.length||rows.length>backupPartRows)return rejects(400,'Неверная часть копии');
    const clean=JSON.stringify(rows.map(r=>restoreRow(target as BackupTable,r)));
    const ops=await env.DB.batch<{matches:number}>([
      q(env,'INSERT INTO restore_parts(job_id,seq,target,payload) SELECT ?,?,?,? WHERE EXISTS (SELECT 1 FROM restore_jobs WHERE id=? AND finished=0 AND expires_ms>? AND parts>?) ON CONFLICT DO NOTHING',id,seq,target,clean,id,stamp,seq),
      q(env,'SELECT (target=? AND payload=?) AS matches FROM restore_parts WHERE job_id=? AND seq=?',target,clean,id,seq),
    ]);
    if(!ops[1].results[0]?.matches)return rejects(409,'Часть копии не принята. Начни восстановление заново.');
    return json({ok:true});
  }
  keysOnly(b,['id','confirm']);
  if(step!=='finish'||b.confirm!==restoreConfirm)return rejects(400,'Нужно подтверждение восстановления');
  const job=await q(env,'SELECT parts,profile,finished FROM restore_jobs WHERE id=? AND expires_ms>?',id,stamp).first<RestoreJob>();
  if(!job)return rejects(409,'Восстановление истекло. Выбери копию ещё раз.');
  if(job.finished)return json({ok:true});
  const profile=restoreProfile(JSON.parse(job.profile));
  const ops:D1PreparedStatement[]=[];
  if(Object.keys(profile).length){
    profile.updated_at=now();
    ops.push(q(env,'UPDATE settings SET '+Object.keys(profile).map(k=>k+'=?').join(',')+' WHERE id=1 AND '+ready+' AND '+emptyProfile,...props(profile),id,stamp));
  }
  // Each validated part remains under D1's bound-string limit. These writes and
  // the audit event share one D1 batch transaction; a broken FK rolls all back.
  for(const table of backupTables){
    const cols=tableColumns(table);
    ops.push(q(env,'INSERT INTO '+table+' ('+cols.join(',')+') SELECT '+cols.map(c=>extract(c,'r.value')).join(',')+
      ' FROM restore_parts p CROSS JOIN json_each(p.payload) r WHERE p.job_id=? AND p.target=? AND '+ready+' ON CONFLICT DO NOTHING',id,table,id,stamp));
  }
  ops.push(q(env,"INSERT INTO activity_log(id,entity_type,entity_id,action,label,created_at) SELECT ?,'backup',NULL,'restored','',? WHERE "+ready,crypto.randomUUID(),now(),id,stamp));
  ops.push(q(env,'UPDATE restore_jobs SET finished=1 WHERE id=? AND '+ready,id,id,stamp));
  ops.push(q(env,'DELETE FROM restore_parts WHERE job_id=? AND EXISTS (SELECT 1 FROM restore_jobs WHERE id=? AND finished=1)',id,id));
  const out=await env.DB.batch(ops);
  if(!out.at(-2)?.meta.changes){
    const fixed=await q(env,'SELECT finished FROM restore_jobs WHERE id=?',id).first<{finished:number}>();
    if(!fixed?.finished)return rejects(409,'Копия загружена не полностью. Данные не изменены.');
  }
  return json({ok:true});
}
async function importNml(req:Request,env:Env,kind:string){
  const b=await body(req);
  if(kind==='nml-tracks'){
    keysOnly(b,['tracks']);
    if(!Array.isArray(b.tracks)||!b.tracks.length||b.tracks.length>100)return rejects(400,'Недопустимый пакет треков');
    const stamp=now();
    const rows=b.tracks.map((x:unknown)=>{
      if(!isObj(x)||typeof x.id!=='string'||!/^nmlt-[0-9a-f]{40}$/.test(x.id))throw new InputError('Неверный ID импортируемого трека');
      return {id:x.id,...normalize('tracks',x,true,['id']),created_at:stamp,updated_at:stamp};
    });
    if(new Set(rows.map(r=>r.id)).size!==rows.length)return rejects(400,'Дубликаты внутри пакета');
    const out=await env.DB.batch([merge(env,'tracks',rows)]);
    return json({ok:true,inserted:out[0].meta.changes??0});
  }
  keysOnly(b,['id','name','track_ids']);
  if(typeof b.id!=='string'||!/^nmls-[0-9a-f]{40}$/.test(b.id)||!Array.isArray(b.track_ids)||!b.track_ids.length||b.track_ids.length>1000)return rejects(400,'Недопустимый плейлист');
  const id=b.id,trackIds=b.track_ids.map(sqlId);
  if(new Set(trackIds).size!==trackIds.length)return rejects(400,'Дубликаты треков в плейлисте');
  const item=normalize('setlists',{name:b.name,description:'Импорт из Traktor NML'},true);
  if(await find(env,'setlists',id))return json({ok:true,already_exists:true});
  const stamp=now();
  await env.DB.batch([
    add(env,'setlists',{id,...item,created_at:stamp,updated_at:stamp}),
    q(env,'INSERT INTO setlist_tracks(setlist_id,track_id,position) SELECT ?, value, CAST(key AS INTEGER) FROM json_each(?)',id,JSON.stringify(trackIds)),
    activity(env,'setlists',id,'created',item),
  ]);
  return json({ok:true},201);
}
async function api(req:Request,env:Env,url:URL){
  if(!configured(env))return rejects(503,'Вход ещё не настроен');
  if(req.method!=='GET'){
    if(req.headers.get('Origin')!==url.origin||req.headers.get('Sec-Fetch-Site')==='cross-site')return rejects(403,'Запрос с другого сайта отклонён');
  }
  const path=url.pathname.slice(5);
  if(path==='session'&&req.method==='GET')return json({authenticated:await isSignedIn(req,env,url)});
  if(path==='login'&&req.method==='POST'){
    const attempt=await loginAttempt(env.DB,env,req);
    if(!attempt.allowed)return json({error:'Слишком много попыток входа. Попробуй позже.'},429,{'Retry-After':String(attempt.retryAfter)});
    const b=await body(req,4096);keysOnly(b,['password']);
    if(typeof b.password!=='string'||b.password.length>512||!await checkPassword(env,b.password))return rejects(401,'Неверный пароль');
    return json({ok:true},200,{'Set-Cookie':cookieValue(url,await signSession(env,url))});
  }
  if(path==='logout'&&req.method==='POST')return json({ok:true},200,{'Set-Cookie':cookieValue(url,'',true)});
  if(!await isSignedIn(req,env,url))return rejects(401,'Войди, чтобы продолжить');
  if(path==='data'&&req.method==='GET')return json(await data(env));
  if(path==='backup'&&req.method==='GET')return json({version:1,exported_at:now(),data:await data(env,true)},200,{'Content-Disposition':'attachment; filename="dj-desk-backup.json"'});
  if(path==='restore'&&req.method==='POST')return restore(req,env);
  if(/^restore\/(start|part|finish|cancel)$/.test(path)&&req.method==='POST')return restoreMany(req,env,path.split('/')[1]);
  if((path==='import/nml-tracks'||path==='import/nml-set')&&req.method==='POST')return importNml(req,env,path.split('/')[1]);
  const [name,id,sub,extra]=path.split('/');
  const table=tableOf(name);
  if(extra)return rejects(404,'Маршрут не найден');
  if(table==='settings'&&!id&&req.method==='PATCH')return save(req,env,table);
  if(table!=='settings'&&!id&&req.method==='POST')return save(req,env,table);
  if(id&&table!=='settings'){
    const key=sqlId(id);
    if(sub==='tracks'&&table==='setlists'&&req.method==='PUT')return orderTracks(req,env,key);
    if(!sub&&req.method==='PATCH')return save(req,env,table,key);
    if(!sub&&req.method==='DELETE')return erase(req,env,table,key);
  }
  return rejects(405,'Метод не поддерживается');
}
export default {async fetch(req:Request,env:Env){
  const url=new URL(req.url);
  if(url.pathname.startsWith('/api/'))try {return await api(req,env,url);}catch(err){
    if(err instanceof ApiError)return json({error:err.message},err.status);
    if(err instanceof InputError)return json({error:err.message},400);
    if(err instanceof Error&&/constraint/i.test(err.message))return json({error:'Не удалось сохранить: проверь связанные записи и отсутствие дублей'},409);
    return json({error:'Сбой базы или сервера. Попробуй ещё раз.'},500);
  }
  const res=await env.ASSETS.fetch(req);
  const headers=new Headers(res.headers);
  if(headers.get('Content-Type')?.includes('text/html'))headers.set('Cache-Control','no-cache');
  for(const k of ['X-Content-Type-Options','X-Frame-Options'])headers.set(k,readHeaders[k as keyof typeof readHeaders]);
  // no-referrer on the document can make a same-origin browser POST send Origin: null.
  // Keep the strict API origin enforcement; suppress cross-origin referrers instead.
  headers.set('Referrer-Policy','same-origin');
  headers.set('Content-Security-Policy',"default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'");
  return new Response(res.body,{status:res.status,statusText:res.statusText,headers});
}};
