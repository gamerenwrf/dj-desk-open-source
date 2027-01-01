import {useEffect,useRef,useState} from 'react'
import {FileUp} from 'lucide-react'
import {identity,nmlId,parseNmlFile,type NmlPreview,type NmlTrack} from './nml'
type Existing={id:string;title:string;artist:string;duration_seconds:number|null}

async function post(path:string,body:unknown) {
  const response=await fetch('/api/import/'+path,{method:'POST',credentials:'same-origin',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)})
  const data=await response.json().catch(()=>null)
  if(!response.ok)throw Error(response.status===401?'Сессия истекла. Войди снова.':data?.error||'Сервер не сохранил этот пакет.')
}
export function NmlImport({existing,refresh}:{existing:Existing[];refresh:()=>Promise<void>}){
  const dialog=useRef<HTMLDialogElement>(null)
  const revision=useRef(0), locked=useRef(false)
  const [open,setOpen]=useState(false),[reading,setReading]=useState(false),[busy,setBusy]=useState(false)
  const [preview,setPreview]=useState<NmlPreview>(),[withLists,setWithLists]=useState(true),[status,setStatus]=useState(''),[error,setError]=useState('')
  useEffect(()=>{if(open&&!dialog.current?.open)dialog.current?.showModal()},[open])
  async function pick(file?:File){
    const current=++revision.current
    setPreview(undefined);setError('');setStatus('');if(!file)return
    setReading(true)
    try{const parsed=await parseNmlFile(file);if(current===revision.current)setPreview(parsed)}
    catch(e){if(current===revision.current)setError(e instanceof Error?e.message:'Не удалось разобрать файл.')}
    finally{if(current===revision.current)setReading(false)}
  }
  function close(){if(locked.current)return;revision.current++;dialog.current?.close();setOpen(false);setReading(false);setPreview(undefined);setError('');setStatus('')}
  async function save(){
    if(!preview||locked.current)return
    locked.current=true;setBusy(true);setError('')
    let count=0
    try{
      const used=new Map(existing.map(t=>[identity(t),t.id])),ids:string[]=[]
      let pending:({id:string}&NmlTrack)[]=[],bytes=0
      const enc=new TextEncoder()
      async function flush(){
        if(!pending.length)return
        await post('nml-tracks',{tracks:pending});count+=pending.length;pending=[];bytes=0
        setStatus('Проверено и сохранено новых записей: '+count)
      }
      for(const track of preview.tracks){
        const key=identity(track),old=used.get(key)
        if(old){ids.push(old);continue}
        const id=await nmlId('nmlt',key);ids.push(id)
        const row={id,...track};const size=enc.encode(JSON.stringify(row)).length
        if(pending.length>=100||bytes+size>75000)await flush()
        pending.push(row);bytes+=size+1
      }
      await flush()
      let sets=0
      if(withLists)for(const playlist of preview.playlists){
        const track_ids=[...new Set(playlist.indices.map(i=>ids[i]))]
        const id=await nmlId('nmls',JSON.stringify([playlist.name,track_ids]))
        await post('nml-set',{id,name:playlist.name,track_ids});sets++
        setStatus('Обработано плейлистов: '+sets+' из '+preview.playlists.length)
      }
      setPreview(undefined)
      try{await refresh();setStatus('Импорт завершён. Треков в файле: '+preview.tracks.length+'. Плейлистов обработано: '+sets+'.')}
      catch{setStatus('Импорт завершён. Обнови страницу, чтобы увидеть записи.')}
    }catch(e){setError((e instanceof Error?e.message:'Ошибка импорта.')+' Уже сохранённые пакеты останутся. Можно повторить импорт без дублей.');try{await refresh()}catch{/* show original failure */}}
    finally{locked.current=false;setBusy(false)}
  }
  return <><button type="button" className="w-btn" onClick={()=>setOpen(true)}><FileUp size={16}/>Импорт .nml</button>{open&&<dialog ref={dialog} className="w-dialog" aria-label="Импорт Traktor NML" onCancel={e=>{e.preventDefault();close()}}>
    <div className="w-dialog-head"><h2>Импорт Traktor NML</h2><p>Файл разбирается на устройстве. В DJ Desk сохраняются только метаданные и порядок треков, без аудио и путей к файлам.</p></div>
    <div className="w-dialog-body">
      <label className="w-field"><span>Файл .nml</span><input className="w-input" type="file" accept=".nml,application/xml,text/xml" disabled={busy} onChange={e=>void pick(e.currentTarget.files?.[0])}/></label>
      {reading&&<p role="status">Читаю файл…</p>}
      {preview&&<div className="w-stack"><p><strong>{preview.tracks.length} треков · {preview.playlists.length} плейлистов</strong></p>{preview.playlists.length>0&&<label className="w-check-line"><input type="checkbox" checked={withLists} disabled={busy} onChange={e=>setWithLists(e.target.checked)}/>Также создать сеты из плейлистов</label>}<p>Записи, уже найденные в библиотеке, не перезаписываются.</p>{preview.playlists.length>0&&<p>Плейлисты: {preview.playlists.slice(0,5).map(x=>x.name).join(', ')}{preview.playlists.length>5?'…':''}</p>}
        {(preview.skipped+preview.unresolved+preview.trimmed)>0&&<p>Пропущенные или повторные треки: {preview.skipped}. Неразрешённые ссылки: {preview.unresolved}. Треков сверх лимита сета: {preview.trimmed}.</p>}
        <ol className="w-nml-list">{preview.tracks.slice(0,5).map((t,i)=><li key={i}>{t.artist} · {t.title}</li>)}</ol>
      </div>}
      {status&&<p role="status" className="w-notice">{status}</p>}{error&&<p role="alert" className="w-error">{error}</p>}
    </div>
    <div className="w-dialog-footer"><button type="button" className="w-btn" disabled={busy} onClick={close}>Закрыть</button><button type="button" className="w-btn w-btn-primary" disabled={busy||reading||!preview} onClick={()=>void save()}>{busy?'Сохраняю…':'Сохранить импорт'}</button></div>
  </dialog>}</>
}
