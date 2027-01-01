import { backupMaxBytes, backupMaxLabel, readBackup, restoreConfirm, splitBackup, type BackupObject } from './backup-format'
export { readBackup } from './backup-format'
import { useEffect, useId, useMemo, useRef, useState } from 'react'
import type { FormEvent, ReactNode } from 'react'
import {
  ArrowDown, ArrowUp, Check, ChevronRight, ClipboardCheck, Download, FileJson,
  FileUp, Headphones, ListMusic, Music2, Pencil, Plus, Search, Settings2, Trash2,
} from 'lucide-react'
import './workspace.css'
import {NmlImport} from './nml-import'

type Page = 'setlists' | 'checklist' | 'settings'
type Props = { snapshot: unknown; refresh: () => Promise<void> }
type Track = { id: string; title: string; artist: string; bpm: number | null; musical_key: string | null; genre: string | null; duration_seconds: number | null; notes: string | null }
type Set = { id: string; name: string; description: string | null; genre: string | null; mood: string | null; audience: string | null }
type SetTrack = { setlist_id: string; track_id: string; position: number }
type EventRef = { id: string; title: string; start_at: string; status?: string }
type Template = { id: string; name: string }
type EventChecklist = { id: string; event_id: string; template_id: string | null; name: string }
type Item = { id: string; title: string; category: string | null; template_id: string | null; event_checklist_id: string | null; completed_at: string | null; position: number }
type Prefs = { brand_name: string; dj_name: string; timezone: string; locale: string; currency: string; compact: boolean | number }
type Data = {
  tracks: Track[]; setlists: Set[]; setlist_tracks: SetTrack[]; events: EventRef[];
  checklist_templates: Template[]; checklist_items: Item[];
  event_checklists: EventChecklist[]; settings: Partial<Prefs> | null;
}
type DialogSpec = { title: string; subtitle?: string; confirm?: string; danger?: boolean; children: ReactNode; onSave: (form: FormData) => Promise<void> }

const fields = (data: FormData, key: string) => String(data.get(key) ?? '').trim()
const optional = (data: FormData, key: string) => fields(data, key) || null
const integer = (data: FormData, key: string) => fields(data, key) ? Number(fields(data, key)) : null
const msg = (e: unknown) => e instanceof Error ? e.message : 'Не удалось выполнить операцию.'
const contains = (value: string | null | undefined, text: string) => (value ?? '').toLocaleLowerCase('ru').includes(text)
const list = <T,>(v: unknown): T[] => Array.isArray(v) ? v as T[] : []
const getData = (snapshot: unknown): Data => {
  const d = (snapshot ?? {}) as Partial<Data>
  return {
    tracks: list(d.tracks), setlists: list(d.setlists), setlist_tracks: list(d.setlist_tracks), events: list(d.events),
    checklist_templates: list(d.checklist_templates), checklist_items: list(d.checklist_items),
    event_checklists: list(d.event_checklists), settings: d.settings ?? null,
  }
}

async function request<T>(path: string, method = 'GET', body?: unknown): Promise<T> {
  const response = await fetch(path, {
    method, credentials: 'same-origin', cache: 'no-store',
    ...(body === undefined ? {} : { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }),
  })
  let data: unknown = null
  try { data = await response.json() } catch { /* Non-JSON failures use status text below. */ }
  if (!response.ok) {
    if (response.status === 401) throw new Error('Сессия истекла. Обнови страницу и войди снова.')
    const error = (data as { error?: unknown } | null)?.error
    throw new Error(typeof error === 'string' && !/[<>]/.test(error) ? error : 'Сервер не сохранил изменения. Попробуй ещё раз.')
  }
  return data as T
}
const path = (resource: string, id?: string) => '/api/' + resource + (id ? '/' + encodeURIComponent(id) : '')
const remove = (resource: string, id: string) => request(path(resource, id), 'DELETE', { confirm: true })
const upsert = (resource: string, input: unknown, id?: string) => request<{ id?: string }>(path(resource, id), id ? 'PATCH' : 'POST', input)

function useWork(refresh: () => Promise<void>) {
  const running = useRef(false)
  const [busy, setBusy] = useState(false)
  const [notice, setNotice] = useState('')
  const [error, setError] = useState('')
  async function run<T>(op: () => Promise<T>, confirmation?: string): Promise<T> {
    if (running.current) throw new Error('Дождись завершения текущей операции.')
    running.current = true
    setBusy(true); setError(''); setNotice('')
    try {
      const result = await op()
      if (confirmation) setNotice(confirmation)
      try { await refresh() } catch { setNotice('Изменения сохранены. Обнови страницу, чтобы их увидеть.') }
      return result
    } finally { running.current = false; setBusy(false) }
  }
  function quick<T>(op: () => Promise<T>, confirmation?: string) { void run(op, confirmation).catch(e => setError(msg(e))) }
  return { busy, notice, error, run, quick, setError, setNotice }
}

function Button({ children, primary, danger, icon, ...rest }: React.ButtonHTMLAttributes<HTMLButtonElement> & { primary?: boolean; danger?: boolean; icon?: boolean }) {
  return <button type="button" className={'w-btn' + (primary ? ' w-btn-primary' : '') + (danger ? ' w-btn-danger' : '') + (icon ? ' w-btn-icon' : '')} {...rest}>{children}</button>
}
function Field({ title, children, className = '' }: { title: string; children: ReactNode; className?: string }) {
  return <label className={'w-field ' + className}><span>{title}</span>{children}</label>
}
function Text({ label, wide, ...props }: React.InputHTMLAttributes<HTMLInputElement> & { label: string; wide?: boolean }) {
  return <Field title={label} className={wide ? 'w-span' : undefined}><input className="w-input" {...props}/></Field>
}
function Area({ label, ...props }: React.TextareaHTMLAttributes<HTMLTextAreaElement> & { label: string }) {
  return <Field title={label} className="w-span"><textarea className="w-area" {...props}/></Field>
}
function Head({ icon, label, title, description, children }: { icon: ReactNode; label: string; title: string; description: string; children?: ReactNode }) {
  return <header className="w-index"><div><div className="w-kicker">{icon}{label}</div><h1>{title}</h1><p>{description}</p></div>{children}</header>
}
function Empty({ icon, title, description, children }: { icon: ReactNode; title: string; description: string; children?: ReactNode }) {
  return <div className="w-empty">{icon}<strong>{title}</strong><p>{description}</p>{children}</div>
}
function Status({ notice, error }: { notice?: string; error?: string }) {
  return <>{error && <div role="alert" className="w-error">{error}</div>}{notice && <div role="status" className="w-notice">{notice}</div>}</>
}
function Dialog({ spec, onClose, progress }: { spec: DialogSpec; onClose: () => void; progress?: string }) {
  const ref = useRef<HTMLDialogElement>(null)
  const id = useId()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  useEffect(() => {
    const node = ref.current
    if (node && !node.open) node.showModal()
    return () => { if (node?.open) node.close() }
  }, [])
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    if (busy) return
    const data = new FormData(e.currentTarget)
    setBusy(true); setError('')
    try { await spec.onSave(data); onClose() } catch (e) { setError(msg(e)); setBusy(false) }
  }
  return <dialog ref={ref} className="w-dialog" aria-labelledby={id} onCancel={e => { e.preventDefault(); if (!busy) onClose() }}>
    <form onSubmit={submit}>
      <div className="w-panel-head"><div><h2 id={id}>{spec.title}</h2>{spec.subtitle && <p>{spec.subtitle}</p>}</div></div>
      <div className="w-dialog-body">
        <fieldset disabled={busy}>{spec.children}</fieldset>
        <Status error={error} notice={busy ? progress : undefined}/>
      </div>
      <footer className="w-dialog-footer">
        <Button onClick={onClose} disabled={busy}>Отмена</Button>
        <Button type="submit" primary={!spec.danger} danger={spec.danger} disabled={busy}>{busy ? 'Выполняется…' : (spec.confirm ?? 'Сохранить')}</Button>
      </footer>
    </form>
  </dialog>
}

function Confirm({ title, text, action, onClose }: { title: string; text: string; action: () => Promise<void>; onClose: () => void }) {
  return <Dialog spec={{ title, danger: true, confirm: 'Удалить', onSave: action, children: <p className="w-subtle">{text}</p> }} onClose={onClose}/>
}
function duration(n: number) {
  const seconds = Math.max(0, Math.trunc(n || 0))
  const mm = (value: number) => String(value).padStart(2, '0')
  return seconds >= 3600 ? [Math.floor(seconds / 3600), mm(Math.floor(seconds / 60) % 60), mm(seconds % 60)].join(':') : Math.floor(seconds / 60) + ':' + mm(seconds % 60)
}
function durationForm(track?: Track) {
  return track?.duration_seconds ? duration(track.duration_seconds) : ''
}
function parseDuration(raw: string): number | null {
  if (!raw) return null
  if (!/^(?:\d{1,2}:)?\d{1,3}:[0-5]\d$/.test(raw)) throw new Error('Введи длительность как минуты:секунды, например 4:32.')
  const [last, prev, hour] = raw.split(':').map(Number).reverse()
  if (hour !== undefined && prev >= 60) throw new Error('В формате часы:минуты:секунды минуты должны быть меньше 60.')
  const seconds = (hour ?? 0) * 3600 + prev * 60 + last
  if (seconds < 1 || seconds > 86400) throw new Error('Длительность должна быть от секунды до 24 часов.')
  return seconds
}
function pill(text: string | null | undefined) { return text ? <span className="w-pill" key={text}>{text}</span> : null }

export function toSetlistCsv(tracks: Track[]) {
  // Neutralize spreadsheet formulas, including control whitespace before the first operator.
  const cell = (value: unknown) => {
    let v = String(value ?? '')
    if (/^[\t\r\n]|^[\s\uFEFF]*[=+\-@＝＋－＠]/u.test(v)) v = "'" + v
    return '"' + v.replaceAll('"', '""') + '"'
  }
  const header = ['№', 'Название', 'Исполнитель', 'BPM', 'Тональность', 'Жанр', 'Длительность', 'Примечание']
  return '\uFEFF' + [header, ...tracks.map((t, i) => [i + 1, t.title, t.artist, t.bpm, t.musical_key, t.genre, t.duration_seconds ? duration(t.duration_seconds) : '', t.notes])].map(row => row.map(cell).join(';')).join('\r\n') + '\r\n'
}

function download(content: string, mime: string, filename: string) {
  const url = URL.createObjectURL(new Blob([content], { type: mime }))
  const a = document.createElement('a'); a.href = url; a.download = filename
  document.body.append(a); a.click(); a.remove()
  // Safari starts the download on the next tick.
  window.setTimeout(() => URL.revokeObjectURL(url), 1_000)
}
function filename(v: string) { return v.replace(/[^\p{L}\p{N}\-_. ]+/gu, '_').trim().slice(0, 64) || 'setlist' }

type FilterState = { q: string; genre: string; bpmMin: string; bpmMax: string; key: string }
const emptyFilter: FilterState = { q: '', genre: '', bpmMin: '', bpmMax: '', key: '' }
const selectFrom = (tracks: Track[], key: 'genre' | 'musical_key') => [...new Set(tracks.map(t => t[key]).filter((v): v is string => !!v))].sort((a, b) => a.localeCompare(b, 'ru'))
function isMatch(t: Track, filter: FilterState) {
  const q = filter.q.trim().toLocaleLowerCase('ru')
  return [t.title, t.artist, t.genre, t.notes].some(v => contains(v, q))
    && (!filter.genre || t.genre === filter.genre)
    && (!filter.key || t.musical_key === filter.key)
    && (!filter.bpmMin || (t.bpm != null && t.bpm >= Number(filter.bpmMin)))
    && (!filter.bpmMax || (t.bpm != null && t.bpm <= Number(filter.bpmMax)))
}
function Filters({ state: f, change, tracks }: { state: FilterState; change: (input: FilterState) => void; tracks: Track[] }) {
  return <div className="w-filter">
    <Field title="Название или исполнитель" className="w-search"><input type="search" className="w-input" value={f.q} placeholder="Поиск трека" onChange={e => change({ ...f, q: e.target.value })}/></Field>
    <Field title="Жанр"><select className="w-input" value={f.genre} onChange={e => change({ ...f, genre: e.target.value })}><option value="">Все жанры</option>{selectFrom(tracks, 'genre').map(v => <option key={v}>{v}</option>)}</select></Field>
    <Text label="BPM от" type="number" min={1} max={500} value={f.bpmMin} onChange={e => change({ ...f, bpmMin: e.target.value })}/>
    <Text label="BPM до" type="number" min={1} max={500} value={f.bpmMax} onChange={e => change({ ...f, bpmMax: e.target.value })}/>
    <Field title="Тональность"><select className="w-input" value={f.key} onChange={e => change({ ...f, key: e.target.value })}><option value="">Все</option>{selectFrom(tracks, 'musical_key').map(v => <option key={v}>{v}</option>)}</select></Field>
    {Object.values(f).some(Boolean) && <div className="w-filter-reset"><Button onClick={() => change(emptyFilter)}>Сбросить</Button></div>}
  </div>
}

export function Setlists({ snapshot, refresh }: Props) {
  const d = getData(snapshot)
  const w = useWork(refresh)
  const [mode, setMode] = useState<'sets' | 'tracks'>('sets')
  const [selected, setSelected] = useState<string | null>(null)
  const [filter, setFilter] = useState(emptyFilter)
  const [dialog, setDialog] = useState<DialogSpec | null>(null)
  const [confirmation, setConfirmation] = useState<{ title: string; text: string; action: () => Promise<void> } | null>(null)
  const current = d.setlists.find(s => s.id === selected) ?? d.setlists[0]
  const order = d.setlist_tracks.filter(r => r.setlist_id === current?.id).sort((a, b) => a.position - b.position).map(r => r.track_id)
  const trackMap = new Map(d.tracks.map(t => [t.id, t]))
  const ordered = order.flatMap(id => trackMap.has(id) ? [trackMap.get(id)!] : [])
  const total = ordered.reduce((v, t) => v + (t.duration_seconds ?? 0), 0)

  function setForm(set?: Set) {
    setDialog({ title: set ? 'Изменить сет' : 'Новый сет', children: <div className="w-grid2">
      <Text name="name" label="Название" wide required maxLength={160} defaultValue={set?.name} placeholder="Например, разогрев · 60 минут"/>
      <Text name="genre" label="Жанр" maxLength={100} defaultValue={set?.genre ?? ''}/>
      <Text name="mood" label="Настроение" maxLength={100} defaultValue={set?.mood ?? ''}/>
      <Text name="audience" label="Целевая аудитория" wide maxLength={160} defaultValue={set?.audience ?? ''}/>
      <Area name="description" label="Описание" maxLength={4000} defaultValue={set?.description ?? ''}/>
    </div>, onSave: async form => {
      const result = await w.run(() => upsert('setlists', { name: fields(form, 'name'), genre: fields(form, 'genre'), mood: fields(form, 'mood'), audience: fields(form, 'audience'), description: fields(form, 'description') }, set?.id), 'Сет сохранён.')
      if (result?.id) setSelected(result.id)
    } })
  }
  function replace(setId: string, trackIds: string[]) {
    return request(path('setlists', setId) + '/tracks', 'PUT', { track_ids: trackIds })
  }
  function trackForm(track?: Track) {
    setDialog({ title: track ? 'Изменить трек' : 'Новый трек', subtitle: 'Только метаданные. Аудиофайл не загружается.', children: <div className="w-grid2">
      <Text name="title" label="Название" wide required maxLength={200} defaultValue={track?.title}/>
      <Text name="artist" label="Исполнитель" wide required maxLength={200} defaultValue={track?.artist ?? ''}/>
      <Text name="bpm" label="BPM" type="number" inputMode="decimal" min={1} max={500} step="any" defaultValue={track?.bpm ?? ''}/>
      <Text name="musical_key" label="Тональность" maxLength={24} placeholder="Например, 8A" defaultValue={track?.musical_key ?? ''}/>
      <Text name="genre" label="Жанр" maxLength={80} defaultValue={track?.genre ?? ''}/>
      <Text name="duration" label="Длительность" maxLength={9} placeholder="4:32" defaultValue={durationForm(track)}/>
      <Area name="notes" label="Примечание" maxLength={4000} defaultValue={track?.notes ?? ''}/>
    </div>, onSave: async form => {
      const seconds = parseDuration(fields(form, 'duration'))
      await w.run(() => upsert('tracks', { title: fields(form, 'title'), artist: fields(form, 'artist'), bpm: integer(form, 'bpm'), musical_key: fields(form, 'musical_key'), genre: fields(form, 'genre'), duration_seconds: seconds ?? 0, notes: fields(form, 'notes') }, track?.id), 'Трек сохранён в библиотеке.')
    } })
  }
  function fromLibrary() {
    if (!current) return
    const available = d.tracks.filter(t => !order.includes(t.id))
    setDialog({ title: 'Добавить в сет', subtitle: current.name, confirm: 'Добавить выбранные', children: <TrackPicker tracks={available}/>, onSave: async form => {
      const ids = form.getAll('tracks').map(String).filter(id => available.some(t => t.id === id))
      if (!ids.length) throw new Error('Выбери хотя бы один трек.')
      await w.run(() => replace(current.id, [...order, ...new Set(ids)]), 'Треки добавлены в сет.')
    } })
  }
  function move(track: Track, delta: number) {
    if (!current) return
    const a = order.indexOf(track.id), b = a + delta
    if (a < 0 || b < 0 || b >= order.length) return
    const next = [...order]; [next[a], next[b]] = [next[b], next[a]]
    w.quick(() => replace(current.id, next))
  }
  const visible = d.tracks.filter(t => isMatch(t, filter)).sort((a, b) => a.title.localeCompare(b.title, 'ru'))
  return <section className="workspace w-stack">
    <Head icon={<Music2/>} label="Музыка" title="Музыкальные сеты" description="Порядок треков, библиотека и подготовка программы.">
      <Button primary onClick={() => mode === 'sets' ? setForm() : trackForm()}><Plus/>{mode === 'sets' ? 'Новый сет' : 'Новый трек'}</Button>
    </Head>
    <Status notice={w.notice} error={w.error}/>
    <div className="w-nml-actions"><NmlImport existing={d.tracks} refresh={refresh}/></div>
    <div className="w-tabs" aria-label="Разделы музыки">
      <button type="button" className="w-tab" aria-pressed={mode === 'sets'} onClick={() => setMode('sets')}>Сеты · {d.setlists.length}</button>
      <button type="button" className="w-tab" aria-pressed={mode === 'tracks'} onClick={() => setMode('tracks')}>Библиотека · {d.tracks.length}</button>
    </div>
    {mode === 'sets' ? <div className="w-columns">
      <section className="w-panel"><div className="w-panel-head"><h2>Подборки</h2><ListMusic size={16}/></div>
        {d.setlists.length ? <div className="w-list">{d.setlists.map(set => <button type="button" className="w-choice" key={set.id} aria-pressed={current?.id === set.id} onClick={() => setSelected(set.id)}><span><strong>{set.name}</strong><small>{(set.genre || 'Без жанра') + ' · ' + d.setlist_tracks.filter(r => r.setlist_id === set.id).length + ' тр.'}</small></span><ChevronRight size={14}/></button>)}</div> :
          <Empty icon={<ListMusic/>} title="Подборок пока нет" description="Создай сет для мероприятия или репетиции."/>}
      </section>
      {current ? <section className="w-panel">
        <div className="w-panel-head"><div><h2>{current.name}</h2>{current.description && <p>{current.description}</p>}
          <div className="w-count">{[current.genre, current.mood, current.audience].map((v, i) => v ? <span className="w-pill" key={i}>{v}</span> : null)}
            <span className="w-pill">{ordered.length} тр.</span><span className="w-pill">Длительность: {duration(total)}{ordered.some(t => !t.duration_seconds) ? ' + н/д' : ''}</span>
          </div></div><div className="w-panel-actions">
          <Button title="Экспорт треков CSV" onClick={() => download(toSetlistCsv(ordered), 'text/csv;charset=utf-8', filename(current.name) + '.csv')} disabled={!ordered.length}><Download/>CSV</Button>
          <Button icon title="Изменить сет" aria-label="Изменить сет" onClick={() => setForm(current)}><Pencil/></Button>
          <Button icon title="Удалить сет" aria-label="Удалить сет" onClick={() => setConfirmation({ title: 'Удалить сет?', text: 'Подборка «' + current.name + '» исчезнет. Треки останутся в библиотеке.', action: async () => { await w.run(() => remove('setlists', current.id), 'Сет удалён.') } })}><Trash2/></Button>
        </div></div>
        <div className="w-panel-head"><div><h2>Порядок треков</h2><p>Используй стрелки, чтобы изменить порядок.</p></div><Button onClick={fromLibrary} disabled={w.busy || d.tracks.length === order.length}><Plus/>Из библиотеки</Button></div>
        {ordered.length ? ordered.map((t, i) => <TrackRow key={t.id} track={t} index={i} actions={<>
          <Button icon aria-label={'Поднять: ' + t.title} title="Вверх" disabled={w.busy || i === 0} onClick={() => move(t, -1)}><ArrowUp/></Button>
          <Button icon aria-label={'Опустить: ' + t.title} title="Вниз" disabled={w.busy || i === ordered.length - 1} onClick={() => move(t, 1)}><ArrowDown/></Button>
          <Button icon aria-label={'Изменить: ' + t.title} title="Изменить трек" onClick={() => trackForm(t)}><Pencil/></Button>
          <Button icon aria-label={'Убрать из сета: ' + t.title} title="Убрать из сета" onClick={() => setConfirmation({ title: 'Убрать трек из сета?', text: 'Трек останется в библиотеке.', action: async () => { await w.run(() => replace(current.id, order.filter(id => id !== t.id)), 'Трек убран из сета.') } })}><Trash2/></Button>
        </>}/>) : <Empty icon={<Music2/>} title="В этом сете нет треков" description={d.tracks.length ? 'Добавь музыку из библиотеки.' : 'Сначала добавь первый трек в библиотеку.'}>{!d.tracks.length && <Button onClick={() => trackForm()}><Plus/>Добавить трек</Button>}</Empty>}
      </section> : <section className="w-panel"><Empty icon={<Headphones/>} title="Начни с первого сета" description="Подбери треки, выстрой порядок и скачай список в CSV."><Button onClick={() => setForm()} primary><Plus/>Создать сет</Button></Empty></section>}
    </div> : <section className="w-panel">
      <div className="w-panel-head"><div><h2>Библиотека треков</h2><p>Найдено: {visible.length} из {d.tracks.length}</p></div><Music2 size={16}/></div>
      <Filters tracks={d.tracks} state={filter} change={setFilter}/>
      {visible.length ? visible.map(t => <TrackRow key={t.id} track={t} actions={<>
        <Button icon title="Изменить трек" aria-label={'Изменить: ' + t.title} onClick={() => trackForm(t)}><Pencil/></Button>
        <Button icon title="Удалить трек из библиотеки" aria-label={'Удалить: ' + t.title} onClick={() => setConfirmation({ title: 'Удалить трек?', text: 'Трек «' + t.title + '» будет удалён из библиотеки и всех сетов, в которые входит.', action: async () => { await w.run(() => remove('tracks', t.id), 'Трек удалён.') } })}><Trash2/></Button>
      </>}/>) : <Empty icon={<Search/>} title={d.tracks.length ? 'Нет совпадений' : 'Библиотека пуста'} description={d.tracks.length ? 'Проверь поиск или сбрось фильтры.' : 'Добавь артистов, темп и длительность без загрузки аудио.'}/>}
    </section>}
    {dialog && <Dialog spec={dialog} onClose={() => setDialog(null)}/>}
    {confirmation && <Confirm {...confirmation} onClose={() => setConfirmation(null)}/>}
  </section>
}

function TrackRow({ track: t, index, actions }: { track: Track; index?: number; actions: ReactNode }) {
  return <div className="w-row">{index != null && <span className="w-nums">{String(index + 1).padStart(2, '0')}</span>}
    <div className="w-row-copy"><strong>{t.title}</strong><small>{t.artist || 'Исполнитель не указан'}</small>{t.notes && <p>{t.notes}</p>}</div>
    <div className="w-inline">{pill(t.genre)}{pill(t.bpm != null ? t.bpm + ' BPM' : null)}{pill(t.musical_key)}{pill(t.duration_seconds ? duration(t.duration_seconds) : null)}</div>
    <div className="w-panel-actions">{actions}</div></div>
}
function TrackPicker({ tracks }: { tracks: Track[] }) {
  const [q, setQ] = useState('')
  const [chosen, setChosen] = useState<string[]>([])
  const query = q.trim().toLocaleLowerCase('ru')
  return <div className="w-section">
    <Text label="Название или исполнитель" type="search" value={q} onChange={e => setQ(e.target.value)}/>
    <div className="w-picker">{tracks.filter(t => contains(t.title, query) || contains(t.artist, query)).map(t => <label key={t.id} className="w-check-line">
      <input type="checkbox" checked={chosen.includes(t.id)} onChange={e => setChosen(e.target.checked ? [...chosen, t.id] : chosen.filter(id => id !== t.id))}/>
      <span className="w-row-copy"><strong>{t.title}</strong><small>{t.artist || 'Исполнитель не указан'}</small></span>
    </label>)}</div>
    {chosen.map(id => <input type="hidden" name="tracks" value={id} key={id}/>)}
    <p className="w-subtle">Выбрано: {chosen.length}</p>
  </div>
}

function eventDate(e: EventRef, timezone?: string) {
  try {
    return new Intl.DateTimeFormat('ru-RU', { dateStyle: 'medium', timeStyle: 'short', timeZone: timezone || 'Europe/Moscow' }).format(new Date(e.start_at))
  } catch { return e.start_at }
}

export function Checklist({ snapshot, refresh }: Props) {
  const d = getData(snapshot)
  const w = useWork(refresh)
  const [mode, setMode] = useState<'event' | 'template'>('event')
  const [selectedEvent, setSelectedEvent] = useState<string | null>(null)
  const [selectedList, setSelectedList] = useState<string | null>(null)
  const [selectedTemplate, setSelectedTemplate] = useState<string | null>(null)
  const [pendingItem, setPendingItem] = useState<{ id: string; complete: boolean } | null>(null)
  const [dialog, setDialog] = useState<DialogSpec | null>(null)
  const [confirmation, setConfirmation] = useState<{ title: string; text: string; action: () => Promise<void> } | null>(null)
  const events = [...d.events].sort((a, b) => {
    const now = new Date().toISOString()
    const af = a.start_at >= now, bf = b.start_at >= now
    return af === bf ? (af ? a.start_at.localeCompare(b.start_at) : b.start_at.localeCompare(a.start_at)) : af ? -1 : 1
  })
  const event = events.find(e => e.id === selectedEvent) ?? events[0]
  const availableLists = d.event_checklists.filter(l => l.event_id === event?.id)
  const eventList = availableLists.find(l => l.id === selectedList) ?? availableLists[0]
  const template = d.checklist_templates.find(t => t.id === selectedTemplate) ?? d.checklist_templates[0]
  const chosen = mode === 'event' ? eventList : template
  const items = chosen ? d.checklist_items.filter(x => mode === 'event' ? x.event_checklist_id === chosen.id : x.template_id === chosen.id).sort((a, b) => a.position - b.position) : []
  const completed = (x: Item) => pendingItem?.id === x.id ? pendingItem.complete : !!x.completed_at
  const done = items.filter(completed).length
  const groups = new Map<string, Item[]>()
  for (const x of items) {
    const category = x.category?.trim() || 'Без категории'
    groups.set(category, [...(groups.get(category) ?? []), x])
  }

  function templateForm(current?: Template) {
    setDialog({ title: current ? 'Изменить шаблон' : 'Новый шаблон', children: <Text label="Название" name="name" required maxLength={160} defaultValue={current?.name} placeholder="Например, свадьба"/>, onSave: async form => {
      const result = await w.run(() => upsert('checklist_templates', { name: fields(form, 'name') }, current?.id), 'Шаблон сохранён.')
      if (result?.id) setSelectedTemplate(result.id)
    } })
  }
  function listForm(current?: EventChecklist) {
    if (!event) return
    setDialog({ title: current ? 'Изменить чек-лист' : 'Новый чек-лист', subtitle: event.title, children: <>
      <Text label="Название" name="name" maxLength={160} required defaultValue={current?.name || 'Подготовка'}/>
      {!current && <Field title="Шаблон"><select className="w-input" name="template_id"><option value="">Пустой чек-лист</option>{d.checklist_templates.map(t => <option key={t.id} value={t.id}>{t.name}</option>)}</select></Field>}
    </>, onSave: async form => {
      const data = current ? { name: fields(form, 'name') } : { name: fields(form, 'name'), event_id: event.id, template_id: optional(form, 'template_id') }
      const result = await w.run(() => upsert('event_checklists', data, current?.id), 'Чек-лист сохранён.')
      if (result?.id) setSelectedList(result.id)
    } })
  }
  function itemForm(item?: Item) {
    if (!chosen) return
    setDialog({ title: item ? 'Изменить задачу' : 'Новая задача', subtitle: chosen.name, children: <>
      <Text label="Задача" name="title" maxLength={240} required defaultValue={item?.title} placeholder="Например, проверить запасной кабель"/>
      <Text label="Категория" name="category" list="checklist-categories" maxLength={100} defaultValue={item?.category ?? ''} placeholder="Например, Оборудование"/>
      <datalist id="checklist-categories">{[...new Set(['Оборудование', 'Музыка', 'Перед мероприятием', ...groups.keys()])].filter(v => v !== 'Без категории').map(v => <option key={v}>{v}</option>)}</datalist>
    </>, onSave: async form => {
      const values = { title: fields(form, 'title'), category: fields(form, 'category') || 'Общее' }
      const data = item ? values : { ...values, ...(mode === 'event' ? { event_checklist_id: chosen.id } : { template_id: chosen.id }), position: items.length ? Math.max(...items.map(i => i.position)) + 1 : 0 }
      await w.run(() => upsert('checklist_items', data, item?.id), 'Задача сохранена.')
    } })
  }
  return <section className="workspace w-stack">
    <Head icon={<ClipboardCheck/>} label="Подготовка" title="Чек-листы" description="Оборудование, музыка и задачи перед выездом."/>
    <Status notice={w.notice} error={w.error}/>
    <div className="w-tabs" aria-label="Виды чек-листов">
      <button type="button" className="w-tab" aria-pressed={mode === 'event'} onClick={() => setMode('event')}>Мероприятия</button>
      <button type="button" className="w-tab" aria-pressed={mode === 'template'} onClick={() => setMode('template')}>Шаблоны</button>
    </div>
    <div className="w-columns">
      <section className="w-panel">
        <div className="w-panel-head">
          <h2>{mode === 'event' ? 'Выбор мероприятия' : 'Мои шаблоны'}</h2>
          {mode === 'template' && <Button icon primary title="Новый шаблон" aria-label="Новый шаблон" onClick={() => templateForm()}><Plus/></Button>}
        </div>
        {mode === 'event' ? (events.length ? <div className="w-padded w-section">
          <Field title="Мероприятие"><select className="w-input" value={event?.id ?? ''} onChange={e => { setSelectedEvent(e.target.value); setSelectedList(null) }}>
            {events.map(e => <option key={e.id} value={e.id}>{e.title} · {eventDate(e, d.settings?.timezone)}</option>)}
          </select></Field>
          {availableLists.length > 1 && <Field title="Чек-лист"><select className="w-input" value={eventList?.id || ''} onChange={e => setSelectedList(e.target.value)}>{availableLists.map(l => <option key={l.id} value={l.id}>{l.name}</option>)}</select></Field>}
          <div className="w-inline"><Button onClick={() => listForm()}><Plus/>Создать чек-лист</Button></div>
        </div> : <Empty icon={<ClipboardCheck/>} title="Нет мероприятий" description="Сначала добавь мероприятие в разделе «Мероприятия». Шаблоны можно подготовить здесь в соседней вкладке."/>) : (
          d.checklist_templates.length ? <div className="w-list">{d.checklist_templates.map(t => <button type="button" className="w-choice" key={t.id} aria-pressed={template?.id === t.id} onClick={() => setSelectedTemplate(t.id)}><span><strong>{t.name}</strong><small>Задач: {d.checklist_items.filter(i => i.template_id === t.id).length}</small></span><ChevronRight size={14}/></button>)}</div> :
          <Empty icon={<ClipboardCheck/>} title="Шаблонов пока нет" description="Создай шаблон, чтобы не набирать одни и те же задачи перед каждым выступлением."/>
        )}
      </section>
      {chosen ? <section className="w-panel">
        <div className="w-panel-head"><div className="w-row-copy"><h2>{chosen.name}</h2>
          {mode === 'event' ? <div className="w-progress"><span>Выполнено: {done} из {items.length}</span><progress aria-label="Выполнение задач" value={done} max={Math.max(1, items.length)}/></div> : <p>Пункты копируются в новое мероприятие без отметок о выполнении.</p>}
        </div><div className="w-panel-actions">
          <Button icon title="Изменить название" aria-label="Изменить название" onClick={() => mode === 'event' ? listForm(eventList) : templateForm(template)}><Pencil/></Button>
          <Button icon title="Удалить чек-лист или шаблон" aria-label="Удалить" onClick={() => setConfirmation({
            title: mode === 'event' ? 'Удалить чек-лист?' : 'Удалить шаблон?',
            text: mode === 'event' ? 'Чек-лист и его задачи будут удалены. Мероприятие останется.' : 'Будут удалены только шаблон и его пункты. Уже созданные чек-листы останутся.',
            action: async () => { await w.run(() => remove(mode === 'event' ? 'event_checklists' : 'checklist_templates', chosen.id), 'Удалено.') },
          })}><Trash2/></Button>
          <Button primary onClick={() => itemForm()}><Plus/>Задача</Button>
        </div></div>
        {items.length ? [...groups].map(([category, entries]) => <section key={category} className="w-task-group"><h3>{category}</h3>
          {entries.map(item => <div className="w-row" key={item.id}>
            {mode === 'event' ? <label className="w-check-line">
              <input type="checkbox" checked={completed(item)} disabled={w.busy} onChange={e => {
                const complete = e.currentTarget.checked
                setPendingItem({ id: item.id, complete })
                void w.run(() => upsert('checklist_items', { completed_at: complete ? new Date().toISOString() : null }, item.id)).catch(err => w.setError(msg(err))).finally(() => setPendingItem(null))
              }}/>
              <span className="w-row-copy"><strong>{item.title}</strong></span>
            </label> : <span className="w-row-copy"><strong>{item.title}</strong></span>}
            <div className="w-panel-actions">
              <Button icon title="Изменить задачу" aria-label={'Изменить: ' + item.title} onClick={() => itemForm(item)}><Pencil/></Button>
              <Button icon title="Удалить задачу" aria-label={'Удалить: ' + item.title} onClick={() => setConfirmation({ title: 'Удалить задачу?', text: item.title, action: async () => { await w.run(() => remove('checklist_items', item.id), 'Задача удалена.') } })}><Trash2/></Button>
            </div>
          </div>)}</section>) : <Empty icon={<Check/>} title="Задач пока нет" description="Добавь то, что нужно проверить или взять с собой."/>}
      </section> : <section className="w-panel"><Empty icon={<ClipboardCheck/>}
        title={mode === 'event' ? 'Готовность к выступлению' : 'Повторяющиеся задачи'}
        description={mode === 'event' ? 'Создай пустой чек-лист или скопируй готовый шаблон. Шаблон и список мероприятия редактируются отдельно.' : 'Шаблон пригодится для похожих мероприятий: пункты копируются, а галочки не переносятся.'}>
        {mode === 'event' ? event && <Button primary onClick={() => listForm()}><Plus/>Создать чек-лист</Button> : <Button primary onClick={() => templateForm()}><Plus/>Создать шаблон</Button>}
      </Empty></section>}
    </div>
    {dialog && <Dialog spec={dialog} onClose={() => setDialog(null)}/>}
    {confirmation && <Confirm {...confirmation} onClose={() => setConfirmation(null)}/>}
  </section>
}

function zoneList(current: string) {
  const intl = Intl as typeof Intl & { supportedValuesOf?: (field: 'timeZone') => string[] }
  const fallback = ['UTC', 'Europe/London', 'Europe/Berlin', 'Europe/Moscow', 'Africa/Johannesburg', 'Asia/Dubai', 'Asia/Kolkata', 'Asia/Tokyo', 'Australia/Sydney', 'America/New_York', 'America/Los_Angeles', 'America/Sao_Paulo']
  let supported = fallback
  try { supported = [...fallback, ...(intl.supportedValuesOf?.('timeZone') ?? [])] } catch { /* Older Safari: keep major zones. */ }
  return [...new Set([current, 'UTC', ...supported])].filter(Boolean)
}
function copySummary(backup: BackupObject) {
  const source = backup.data
  const fields: Record<string, string> = { events: 'мероприятия', contacts: 'контакты', tracks: 'треки', financial_transactions: 'операции', setlists: 'сеты' }
  const lengths = Object.entries(fields).filter(([k]) => Array.isArray(source[k])).map(([k, label]) => label + ': ' + (source[k] as unknown[]).length)
  return lengths.join(' · ')
}

export function Settings({ snapshot, refresh }: Props) {
  const d = getData(snapshot)
  const w = useWork(refresh)
  const [dialog, setDialog] = useState<DialogSpec | null>(null)
  const [exporting, setExporting] = useState(false)
  const [restoreProgress, setRestoreProgress] = useState('')
  const [fileName, setFileName] = useState('')
  const [file, setFile] = useState<BackupObject | null>(null)
  const fileInput = useRef<HTMLInputElement>(null)
  const selectionVersion = useRef(0)
  const timezone = d.settings?.timezone || 'Europe/Moscow'
  const zones = useMemo(() => zoneList(timezone), [timezone])
  const profileKey = JSON.stringify(d.settings)
  async function saveProfile(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const form = new FormData(e.currentTarget)
    w.quick(() => request('/api/settings', 'PATCH', {
      brand_name: fields(form, 'brand_name'), dj_name: fields(form, 'dj_name'), timezone: fields(form, 'timezone'),
      locale: 'ru-RU', currency: 'RUB', compact: form.has('compact') ? 1 : 0,
    }), 'Настройки сохранены.')
  }
  async function exportCopy() {
    setExporting(true); w.setError(''); w.setNotice('')
    try {
      const data = await request<BackupObject>('/api/backup')
      if (!data || typeof data !== 'object') throw new Error('Сервер не вернул резервную копию.')
      const json = JSON.stringify(data)
      download(json, 'application/json;charset=utf-8', 'dj-desk-' + new Date().toISOString().slice(0, 10) + '.json')
      w.setNotice(new Blob([json]).size > backupMaxBytes ? 'Копия скачана, но её размер превышает лимит встроенного восстановления (' + backupMaxLabel + ').' : 'Резервная копия скачана.')
    } catch (e) { w.setError(msg(e)) } finally { setExporting(false) }
  }
  async function chooseCopy(selected?: File) {
    const version = ++selectionVersion.current
    setFile(null); setFileName(''); w.setError(''); w.setNotice('')
    if (!selected) return
    try {
      const data = await readBackup(selected)
      if (version !== selectionVersion.current) return
      setFile(data); setFileName(selected.name)
    } catch (e) {
      if (version !== selectionVersion.current) return
      w.setError(msg(e))
      if (fileInput.current) fileInput.current.value = ''
    }
  }
  function confirmRestore() {
    if (!file) return
    setDialog({ title: 'Восстановить из копии?', subtitle: fileName, confirm: 'Восстановить', danger: true, children: <>
      <p className="w-subtle">Копия будет объединена с текущими записями. Существующие записи не удаляются и не перезаписываются. Сначала скачай свежую копию на случай ошибки.</p>
      <Text label="Введи ВОССТАНОВИТЬ для подтверждения" autoComplete="off" name="confirm" required maxLength={13}/>
    </>, onSave: async form => {
      const confirm = fields(form, 'confirm')
      if (confirm !== restoreConfirm) throw new Error('Введи слово ВОССТАНОВИТЬ без изменений.')
      await w.run(async () => {
        setRestoreProgress('Подготавливаю резервную копию…')
        let id: string | undefined
        try {
          const parts = splitBackup(file)
          const started = await request<{ id: string }>('/api/restore/start', 'POST', { confirm, version: file.version, parts: parts.length, settings: file.data.settings })
          id = started.id
          if (!id) throw new Error('Сервер не начал восстановление.')
          for (let i = 0; i < parts.length; i += 3) {
            setRestoreProgress('Загружаю копию: ' + i + ' из ' + parts.length + ' частей')
            const batch = await Promise.allSettled(parts.slice(i, i + 3).map(part => request('/api/restore/part', 'POST', { id, ...part })))
            const failed = batch.find(outcome => outcome.status === 'rejected')
            if (failed?.status === 'rejected') throw failed.reason
          }
          setRestoreProgress('Проверяю связи и добавляю записи…')
          await request('/api/restore/finish', 'POST', { id, confirm })
        } catch (error) {
          if (id) await request('/api/restore/cancel', 'POST', { id }).catch(() => undefined)
          throw error
        } finally { setRestoreProgress('') }
      }, 'Восстановление завершено.')
      setFile(null); setFileName('')
      if (fileInput.current) fileInput.current.value = ''
    } })
  }
  return <section className="workspace w-stack w-settings">
    <Head icon={<Settings2/>} label="Рабочее пространство" title="Настройки" description="Профиль, часовой пояс и резервные копии."/>
    <Status notice={w.notice} error={w.error}/>
    <section className="w-panel">
      <div className="w-panel-head"><div><h2>Профиль DJ</h2><p>Настройки кабинета и отображения дат.</p></div><Headphones size={17}/></div>
      <form className="w-padded" key={profileKey} onSubmit={saveProfile}>
        <div className="w-grid2">
          <Text label="Название бренда" name="brand_name" required maxLength={150} defaultValue={d.settings?.brand_name || 'DJ'}/>
          <Text label="Имя DJ" name="dj_name" required maxLength={120} defaultValue={d.settings?.dj_name || 'DJ'}/>
          <Field title="Часовой пояс" className="w-small-full">
            <select className="w-input" name="timezone" defaultValue={timezone}>{zones.map(zone => <option value={zone} key={zone}>{zone}</option>)}</select>
          </Field>
          <Field title="Валюта расчётов"><input className="w-input" readOnly value="₽ Российский рубль" aria-describedby="currency-note"/></Field>
        </div>
        <p id="currency-note" className="w-restore-details">На первом этапе все финансовые операции учитываются в RUB.</p>
        <label className="w-check-line"><input type="checkbox" name="compact" defaultChecked={!!d.settings?.compact}/><span className="w-row-copy"><strong>Компактный вид списков</strong></span></label>
        <div className="w-inline"><Button type="submit" disabled={w.busy} primary><Check/>Сохранить настройки</Button></div>
      </form>
    </section>
    <section className="w-panel">
      <div className="w-panel-head"><div><h2>Резервные копии</h2><p>Локальный файл со всеми основными данными кабинета.</p></div><FileJson size={17}/></div>
      <div className="w-padded w-section">
        <div className="w-balance"><div className="w-row-copy"><strong>Экспорт в JSON</strong><small>В файле могут быть контакты и суммы. Не отправляй его незнакомым людям.</small></div>
          <Button onClick={() => void exportCopy()} disabled={exporting || w.busy}><Download/>{exporting ? 'Скачиваем…' : 'Скачать JSON'}</Button>
        </div>
        <div className="w-section w-restore">
          <Field title="Файл для восстановления"><input aria-describedby="restore-note" className="w-input" type="file" accept=".json,application/json" ref={fileInput} onChange={e => void chooseCopy(e.target.files?.[0])} disabled={w.busy}/></Field>
          <p id="restore-note" className="w-restore-details">JSON до {backupMaxLabel}. Не закрывай приложение, пока идёт восстановление.</p>
          {file && <p className="w-restore-details">{fileName}{copySummary(file) ? ' · ' + copySummary(file) : ''}</p>}
          <div className="w-inline"><Button onClick={confirmRestore} disabled={!file || w.busy}><FileUp/>Восстановить из копии</Button></div>
        </div>
      </div>
    </section>
    {dialog && <Dialog spec={dialog} progress={restoreProgress} onClose={() => setDialog(null)}/>}
  </section>
}

export function WorkspacePages({ page, ...props }: Props & { page: Page }) {
  if (page === 'setlists') return <Setlists {...props}/>
  if (page === 'checklist') return <Checklist {...props}/>
  return <Settings {...props}/>
}
