export type Value = string|number|null;
export type Row = Record<string,Value>;
type Rule = (x:unknown)=>Value;
const invalid=(label:string):never=>{throw new InputError(label)};
export class InputError extends Error {}
export const sqlId=(x:unknown):string=>typeof x==='string' && /^[a-zA-Z0-9_-]{1,80}$/.test(x)?x:invalid('Некорректный идентификатор');
const str=(max:number,min=0):Rule=>x=>{
  if(typeof x!=='string') return invalid('Ожидается текст');
  const s=x.trim();
  return s.length>=min&&s.length<=max?s:invalid('Проверь длину поля');
};
const num=(max:number,min=0,integer=true):Rule=>x=>typeof x==='number'&&Number.isFinite(x)&&(!integer||Number.isSafeInteger(x))&&x>=min&&x<=max?x:invalid('Число вне допустимого диапазона');
const option=(...items:string[]):Rule=>x=>typeof x==='string'&&items.includes(x)?x:invalid('Неизвестное значение поля');
const nullable=(rule:Rule):Rule=>x=>x===null||x===''?null:rule(x);
const iso:Rule=x=>{
  if(typeof x!=='string'||!/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{3})?Z$/.test(x))return invalid('Время должно быть в UTC');
  const d=new Date(x);
  if(!Number.isFinite(d.getTime()))return invalid('Некорректная дата');
  const result=d.toISOString();
  if(result!==(x.length===20?x.slice(0,-1)+'.000Z':x)) return invalid('Несуществующая дата');
  return result;
};
const timezone:Rule=x=>{
  const z=str(64,1)(x) as string;
  try { Intl.DateTimeFormat('ru',{timeZone:z}).format(); return z; } catch {return invalid('Неизвестный часовой пояс');}
};
const financialCategories=['fee','deposit','extra','other_income','transport','equipment_rental','equipment_purchase','repair','music_software','other_expense'];
type Spec={fields:Record<string,Rule>,required:string[],defaults?:Row,label?:string};
export const specs={
  events:{fields:{title:str(200,1),type:option('graduation','wedding','anniversary','birthday','corporate','other'),start_at:iso,end_at:nullable(iso),venue:str(240),address:str(400),fee_kopecks:num(100_000_000_000),status:option('lead','discussion','confirmed','completed','cancelled'),equipment:str(4000),technical_requirements:str(6000),notes:str(8000)},required:['title','type','start_at'],defaults:{end_at:null,venue:'',address:'',fee_kopecks:0,status:'lead',equipment:'',technical_requirements:'',notes:''},label:'title'},
  contacts:{fields:{name:str(180,1),phone:str(64),telegram:str(100),category:option('host','organizer','dj','sound_engineer','venue','client','other'),notes:str(8000)},required:['name'],defaults:{phone:'',telegram:'',category:'other',notes:''},label:'name'},
  financial_transactions:{fields:{event_id:nullable(sqlId),kind:option('income','expense'),category:option(...financialCategories),amount_kopecks:num(100_000_000_000,1),occurred_at:iso,notes:str(8000),idempotency_key:nullable(sqlId)},required:['kind','category','amount_kopecks','occurred_at'],defaults:{event_id:null,notes:'',idempotency_key:null}},
  tracks:{fields:{title:str(240,1),artist:str(240,1),bpm:nullable(num(500,1,false)),musical_key:str(30),genre:str(80),duration_seconds:num(86400),notes:str(8000)},required:['title','artist'],defaults:{bpm:null,musical_key:'',genre:'',duration_seconds:0,notes:''},label:'title'},
  setlists:{fields:{name:str(240,1),description:str(8000),genre:str(120),mood:str(120),audience:str(240)},required:['name'],defaults:{description:'',genre:'',mood:'',audience:''},label:'name'},
  checklist_templates:{fields:{name:str(240,1)},required:['name'],label:'name'},
  event_checklists:{fields:{event_id:sqlId,template_id:nullable(sqlId),name:str(240,1)},required:['event_id','name'],defaults:{template_id:null},label:'name'},
  checklist_items:{fields:{template_id:nullable(sqlId),event_checklist_id:nullable(sqlId),category:str(120,1),title:str(300,1),position:num(9999),completed_at:nullable(iso)},required:['title'],defaults:{template_id:null,event_checklist_id:null,category:'Общее',position:0,completed_at:null},label:'title'},
  settings:{fields:{brand_name:str(150,1),dj_name:str(150,1),timezone,locale:option('ru-RU'),currency:option('RUB'),compact:x=>x===true||x===1?1:x===false||x===0?0:invalid('Некорректная настройка')},required:[],label:'brand_name'}
} satisfies Record<string,Spec>;
export type Table=keyof typeof specs;
export const tables=Object.keys(specs) as Table[];
export function isObj(x:unknown):x is Record<string,unknown>{return !!x&&typeof x==='object'&&!Array.isArray(x);}
export function normalize(table:Table,input:unknown,create:boolean,extras:string[]=[]):Row {
  if(!isObj(input)) return invalid('Ожидается объект');
  const spec:Spec=specs[table];
  const out:Row=create?{...spec.defaults}:{};
  for(const [key,val] of Object.entries(input)){
    if(Object.hasOwn(spec.fields,key)) out[key]=spec.fields[key](val);
    else if(!extras.includes(key))invalid('Неизвестное поле запроса');
  }
  if(create) for(const key of spec.required) if(!Object.hasOwn(out,key))invalid('Заполни обязательные поля');
  return out;
}
export function crosscheck(table:Table,row:Row,restore=false){
  if(table==='events'&&row.end_at&&String(row.end_at)<String(row.start_at))invalid('Окончание раньше начала');
  if(table==='financial_transactions'){
    const idx=financialCategories.indexOf(String(row.category));
    if((idx<4)!==(row.kind==='income')) invalid('Категория не соответствует виду операции');
    if(!restore&&['fee','deposit'].includes(String(row.category))&&!row.event_id) invalid('Выбери мероприятие для оплаты');
  }
  if(table==='checklist_items'&&(!!row.template_id===!!row.event_checklist_id||Boolean(row.template_id&&row.completed_at)))invalid('Некорректная связь задачи');
}
