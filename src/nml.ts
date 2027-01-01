export type NmlTrack={title:string;artist:string;bpm:number|null;musical_key:string;genre:string;duration_seconds:number;notes:string}
export type NmlPreview={tracks:NmlTrack[];playlists:{name:string;indices:number[]}[];skipped:number;unresolved:number;trimmed:number}
export const nmlMaxBytes=12*1024*1024
const read=(el:Element|null,key:string,max:number)=>(el?.getAttribute(key)??'').trim().normalize('NFC').slice(0,max)
const child=(el:Element|null,tag:string)=>el?Array.from(el.children).find(c=>c.tagName===tag)??null:null
const children=(el:Element|null,tag:string)=>el?Array.from(el.children).filter(c=>c.tagName===tag):[]
const identityText=(s:string)=>s.normalize('NFKC').trim().replace(/\s+/g,' ').toLocaleLowerCase('ru')
const ref=(p:string)=>identityText(p.replace(/\/:/g,'/').replace(/\\/g,'/').replace(/\/+/g,'/'))
export function identity(t:Pick<NmlTrack,'title'|'artist'> & {duration_seconds:number|null}){
  return JSON.stringify([identityText(t.title),identityText(t.artist),t.duration_seconds??0])
}
export async function nmlId(prefix:'nmlt'|'nmls',value:string){
  const digest=new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(value)))
  return prefix+'-'+Array.from(digest.subarray(0,20),x=>x.toString(16).padStart(2,'0')).join('')
}
function refKeys(path:string){
  if(!path)return []
  const k=ref(path), portable=k.replace(/^[^/]+:(?=\/)/,'')
  return Array.from(new Set([k,portable]))
}
function decodeNml(raw:ArrayBuffer){
  const bytes=new Uint8Array(raw), b0=bytes[0], b1=bytes[1]
  if((b0===0xff&&b1===0xfe)||(b0===0x3c&&b1===0))return new TextDecoder('utf-16le',{fatal:true}).decode(raw)
  if((b0===0xfe&&b1===0xff)||(b0===0&&b1===0x3c))return new TextDecoder('utf-16be',{fatal:true}).decode(raw)
  const head=new TextDecoder('windows-1252').decode(bytes.subarray(0,300))
  const encoding=/^\s*<\?xml[^>]+encoding\s*=\s*['"]([a-z0-9_-]+)['"]/i.exec(head)?.[1]?.toLowerCase()
  if(encoding&&!['utf-8','utf8','us-ascii','windows-1251','windows-1252','iso-8859-1'].includes(encoding))
    throw new Error('Эта кодировка не поддерживается. Экспортируй NML в UTF‑8 или UTF‑16.')
  try{return new TextDecoder(encoding??'utf-8',{fatal:true}).decode(raw)}
  catch{throw new Error('Не удалось прочитать кодировку файла. Попробуй экспорт в UTF‑8.')}
}
export async function parseNmlFile(file:File){
  if(!/\.nml$/i.test(file.name))throw new Error('Выбери файл с расширением .nml.')
  if(file.size===0||file.size>nmlMaxBytes)throw new Error('Выбери непустой NML до 12 МБ.')
  return parseNml(decodeNml(await file.arrayBuffer()))
}
export function parseNml(xml:string):NmlPreview{
  if(/<!\s*(?:DOCTYPE|ENTITY)\b/i.test(xml)) throw new Error('Файл содержит неподдерживаемые XML-объявления.')
  const doc=new DOMParser().parseFromString(xml,'application/xml')
  if(doc.querySelector('parsererror')||doc.documentElement?.tagName!=='NML')throw new Error('Это не читаемый XML-файл Traktor NML.')
  const root=doc.documentElement
  const tracks:NmlTrack[]=[],playlists:NmlPreview['playlists']=[]
  const seen=new Map<string,number>(), paths=new Map<string,number|null>()
  let skipped=0,unresolved=0,trimmed=0
  for(const entry of children(child(root,'COLLECTION'),'ENTRY')){
    const title=read(entry,'TITLE',240), artist=read(entry,'ARTIST',240)||'Неизвестный исполнитель'
    if(!title){skipped++;continue}
    const info=child(entry,'INFO'), tempo=Number(read(child(entry,'TEMPO'),'BPM',30)), seconds=Number(read(info,'PLAYTIME',30))
    const key=read(info,'KEY',30)||read(child(entry,'MUSICAL_KEY'),'TEXT',30)
    const rawKey=read(child(entry,'MUSICAL_KEY'),'VALUE',10)
    const track:NmlTrack={title,artist,bpm:tempo>=1&&tempo<=500?Math.round(tempo*100)/100:null,musical_key:key||(/^\d{1,2}$/.test(rawKey)?'Traktor '+rawKey:''),genre:read(info,'GENRE',80),duration_seconds:Math.min(86400,Math.max(0,Math.round(Number.isFinite(seconds)?seconds:0))),notes:read(info,'COMMENT',8000)}
    const sig=identity(track)
    let index=seen.get(sig)
    if(index===undefined){if(tracks.length>=8000)throw new Error('В одном файле поддерживается до 8 000 треков. Раздели библиотеку на несколько NML.');index=tracks.length;seen.set(sig,index);tracks.push(track)}
    else skipped++
    const loc=child(entry,'LOCATION')
    const dir=read(loc,'DIR',3000),name=read(loc,'FILE',500),vol=read(loc,'VOLUME',250)
    if(name){
      for(const path of new Set([...refKeys(vol+dir+name),...refKeys(dir+name)])){
        const before=paths.get(path)
        paths.set(path,before===undefined||before===index?index:null)
      }
    }
  }
  if(!tracks.length)throw new Error('В NML нет треков с названием. Экспортируй коллекцию или плейлист с метаданными.')
  const playlistNodes=Array.from(child(root,'PLAYLISTS')?.getElementsByTagName('PLAYLIST')??[])
  if(playlistNodes.length>300)throw new Error('В одном файле поддерживается до 300 плейлистов. Раздели экспорт на несколько файлов.')
  for(const el of playlistNodes){
    if(el.parentElement?.tagName!=='NODE')continue
    const name=read(el.parentElement,'NAME',240)||'Плейлист Traktor'
    const indices:number[]=[]
    const used=new Set<number>()
    for(const entry of children(el,'ENTRY')){
      const pk=read(child(entry,'PRIMARYKEY'),'KEY',4500)
      let ix:number|undefined
      for(const path of refKeys(pk)){
        const found=paths.get(path)
        if(typeof found==='number'){ix=found;break}
      }
      if(ix===undefined){unresolved++;continue}
      if(used.has(ix))continue
      if(indices.length===1000){trimmed++;continue}
      used.add(ix);indices.push(ix)
    }
    if(indices.length)playlists.push({name,indices})
  }
  return {tracks,playlists,skipped,unresolved,trimmed}
}
