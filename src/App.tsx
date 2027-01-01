import {Suspense,lazy,useCallback,useEffect,useState,type FormEvent,type ReactNode} from 'react'
import {AudioLines,CalendarDays,ChartNoAxesColumn,CheckSquare,Disc3,Ellipsis,LogOut,RefreshCw,Settings as SettingsIcon,Users,WalletCards} from 'lucide-react'
import {LoadBoundary} from './load-boundary'
import {ApiError,Contacts,Dashboard,Empty,Events,Finance,api,dateFmt,message,zoneOf,type Snapshot} from './core-pages'
const WorkspacePages=lazy(()=>import('./workspace-pages').then(module=>({default:module.WorkspacePages})))

type Page='dashboard'|'events'|'finance'|'contacts'|'setlists'|'checklist'|'settings'
const nav=[
 {id:'dashboard',title:'Обзор',icon:ChartNoAxesColumn},
 {id:'events',title:'Мероприятия',icon:CalendarDays},
 {id:'finance',title:'Финансы',icon:WalletCards},
 {id:'contacts',title:'Контакты',icon:Users},
 {id:'setlists',title:'Сеты',icon:Disc3},
 {id:'checklist',title:'Подготовка',icon:CheckSquare},
 {id:'settings',title:'Настройки',icon:SettingsIcon}
] as const
const currentPage=():Page=>nav.find(entry=>entry.id===location.hash.slice(1))?.id??'dashboard'
function Brand({name='DJ'}:{name?:string}){return <div className="brand"><span className="brand-mark"><AudioLines size={21}/></span><div className="brand-text"><span className="brand-name">{name}</span><span className="brand-subtitle">DJ DESK</span></div></div>}
function NavLink({entry,page,onClick}:{entry:typeof nav[number];page:Page;onClick?:()=>void}){const Icon=entry.icon;return <a href={'#'+entry.id} className="nav-link" aria-current={page===entry.id?'page':undefined} onClick={onClick}><Icon className="nav-icon" size={17} aria-hidden="true"/><span>{entry.title}</span></a>}
function AuthScreen({children}:{children:ReactNode}){return <div className="login-screen"><div className="login-box panel stack"><Brand/>{children}</div></div>}
function Login({onLogin}:{onLogin:()=>Promise<void>}){
 const [error,setError]=useState(''),[busy,setBusy]=useState(false)
 async function signin(e:FormEvent<HTMLFormElement>){e.preventDefault();if(busy)return;setError('');setBusy(true);try{const fd=new FormData(e.currentTarget);await api('/login','POST',{password:fd.get('password')});await onLogin()}catch(e){setError(message(e))}finally{setBusy(false)}}
 return <AuthScreen><h1>Вход в DJ Desk</h1><p>Личный рабочий кабинет. Введи пароль владельца, чтобы продолжить.</p><form className="stack" onSubmit={signin}><label className="field">Пароль<input name="password" type="password" autoComplete="current-password" required maxLength={512}/></label>{error&&<p className="alert" role="alert">{error}</p>}<button type="submit" className="button button-primary" disabled={busy}>{busy?'Вход…':'Войти'}</button></form></AuthScreen>
}
export default function App(){
 const [page,setPage]=useState<Page>(currentPage),[auth,setAuth]=useState<boolean|null>(null),[data,setData]=useState<Snapshot|null>(null),[error,setError]=useState(''),[more,setMore]=useState(false),[newEvent,setNewEvent]=useState(false),[openId,setOpenId]=useState<string>(),[ending,setEnding]=useState(false)
 const refresh=useCallback(async()=>{try{setData(await api<Snapshot>('/data'));setError('')}catch(e){if(e instanceof ApiError&&e.status===401){setAuth(false);setData(null)}else setError(message(e));throw e}},[])
 const init=useCallback(async()=>{setError('');try{const r=await api<{authenticated:boolean}>('/session');setAuth(r.authenticated);if(r.authenticated)await refresh()}catch(e){setError(message(e))}},[refresh])
 useEffect(()=>{void init()},[init])
 useEffect(()=>{const navigate=()=>{setPage(currentPage());setMore(false);if(currentPage()!=='events'){setNewEvent(false);setOpenId(undefined)}window.scrollTo(0,0)};window.addEventListener('hashchange',navigate);return()=>window.removeEventListener('hashchange',navigate)},[])
 useEffect(()=>{if(!more)return;const close=(e:KeyboardEvent)=>{if(e.key==='Escape')setMore(false)};window.addEventListener('keydown',close);return()=>window.removeEventListener('keydown',close)},[more])
 const signout=async()=>{setEnding(true);try{await api('/logout','POST',{});setAuth(false);setData(null);setMore(false);setError('')}catch(e){setError(message(e))}finally{setEnding(false)}}
 const afterLogin=async()=>{setAuth(true);await refresh()}
 if(auth===false)return <Login onLogin={afterLogin}/>
 if(!data)return <AuthScreen>{error?<><h1>Не удалось открыть кабинет</h1><p className="alert" role="alert">{error}</p><button className="button" onClick={()=>void init()}><RefreshCw size={15}/> Повторить</button></>:<p role="status">Загружаю рабочее пространство…</p>}</AuthScreen>
 const title=nav.find(x=>x.id===page)?.title??'Обзор',z=zoneOf(data)
 const openEvent=(id:string)=>{setNewEvent(false);setOpenId(id);location.hash='events';setPage('events')}
 const createEvent=()=>{setOpenId(undefined);setNewEvent(true);location.hash='events';setPage('events')}
 const brand=data.settings?.brand_name||'DJ'
 return <div className={'app'+(data.settings?.compact?' compact':'')} data-density={data.settings?.compact?'compact':undefined}><a className="skip-link" href="#main-content" onClick={e=>{e.preventDefault();document.getElementById('main-content')?.focus()}}>К содержимому</a>
 <aside className="side"><a href="#dashboard" aria-label="DJ Desk: обзор"><Brand name={brand}/></a><p className="nav-caption">Рабочее пространство</p><nav aria-label="Основное меню" className="nav-list">{nav.map(entry=><NavLink key={entry.id} entry={entry} page={page}/>)}</nav><div className="side-foot"><div className="account"><span className="account-avatar" aria-hidden="true">DJ</span><span>{data.settings?.dj_name||'Личный кабинет'}</span><button className="button button-quiet icon-button" onClick={()=>void signout()} disabled={ending} aria-label="Выйти"><LogOut size={15}/></button></div></div></aside>
 <div className="main-shell"><header className="topbar"><a href="#dashboard" className="mobile-brand" aria-label="DJ Desk: обзор"><Brand name={brand}/></a><span className="topbar-label"><AudioLines size={15}/> {title}</span><span className="topbar-date">{dateFmt(new Date().toISOString(),z,{weekday:'long',day:'numeric',month:'long'})}</span></header>
 <main id="main-content" tabIndex={-1} className="page-content">{error&&<div className="alert inline" role="alert"><span>{error}</span><button className="button" onClick={()=>void refresh().catch(()=>undefined)}>Обновить</button></div>}
 {page==='dashboard'?<Dashboard data={data} onNew={createEvent} onOpen={openEvent}/>:page==='events'?<Events data={data} reload={refresh} openId={openId} clearOpen={()=>setOpenId(undefined)} quickNew={newEvent} onNewClosed={()=>setNewEvent(false)}/>:page==='finance'?<Finance data={data} reload={refresh}/>:page==='contacts'?<Contacts data={data} reload={refresh} onOpenEvent={openEvent}/>:page==='setlists'||page==='settings'||page==='checklist'?<LoadBoundary key={page} label="Раздел"><Suspense fallback={<p role="status" className="muted">Открываю раздел…</p>}><WorkspacePages page={page} snapshot={data} refresh={refresh}/></Suspense></LoadBoundary>:<Empty icon={<AudioLines/>} title="Раздел не найден"/>}</main>
 </div>
 {more&&<nav id="mobile-more" className="mobile-menu panel" aria-label="Дополнительные разделы">{nav.filter(x=>['contacts','checklist','settings'].includes(x.id)).map(entry=><NavLink key={entry.id} entry={entry} page={page} onClick={()=>setMore(false)}/>)}<button className="nav-link w-full" onClick={()=>void signout()} disabled={ending}><LogOut size={16}/> <span>Выйти</span></button></nav>}
 <nav aria-label="Мобильное меню" className="mobile-nav">{nav.filter(x=>['dashboard','events','finance','setlists'].includes(x.id)).map(entry=><NavLink key={entry.id} entry={entry} page={page} onClick={()=>setMore(false)}/>)}<button className="nav-link" aria-expanded={more} aria-controls={more?'mobile-more':undefined} aria-current={['contacts','checklist','settings'].includes(page)?'page':undefined} onClick={()=>setMore(!more)}><Ellipsis size={17}/><span>Ещё</span></button></nav>
 </div>
}
