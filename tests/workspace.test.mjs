import { test, after } from 'node:test'
import assert from 'node:assert/strict'
import { mkdir, mkdtemp, rm } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { build } from 'esbuild'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'

const base = fileURLToPath(new URL('../', import.meta.url))
const cache = path.join(base, 'node_modules', '.cache')
await mkdir(cache, { recursive: true })
const dir = await mkdtemp(path.join(cache, 'workspace-test-'))
after(() => rm(dir, { recursive: true, force: true }))
const output = path.join(dir, 'ui.mjs')
await build({
  absWorkingDir: base, entryPoints: ['src/workspace-pages.tsx'], outfile: output,
  bundle: true, platform: 'node', format: 'esm', jsx: 'automatic', packages: 'external',
  loader: { '.css': 'empty' },
})
const { WorkspacePages, toSetlistCsv, readBackup } = await import(pathToFileURL(output).href)
const render = (page, snapshot) => renderToStaticMarkup(createElement(WorkspacePages, { page, snapshot, refresh: async () => {} }))
const track = { id: 'm1', title: 'Пробный, "Трек"', artist: 'Артист', bpm: 132, genre: 'House', musical_key: '8A', duration_seconds: 269, notes: '=1+2' }

test('set CSV preserves order and metadata, escapes fields, and neutralizes formulas', () => {
  const csv = toSetlistCsv([track, { ...track, artist: '  @BAD', title: 'Второй', duration_seconds: 0, notes: '\tопасно' }])
  assert.equal(csv[0], '\uFEFF')
  assert.match(csv, /"1";"Пробный, ""Трек""";"Артист";"132";"8A";"House";"4:29";"'=1\+2"/)
  assert.match(csv, /"2";"Второй";"'  @BAD";"132";"8A";"House";"";"'\tопасно"/)
  assert.equal(csv.split('\r\n').length, 4)
})

test('only versioned, bounded backup files reach the restore UI', async () => {
  const good = { version: 1, data: { events: [] } }
  assert.deepEqual(await readBackup(new File(['\uFEFF' + JSON.stringify(good)], 'backup.json')), good)
  for (const invalid of ['', '{', '[]', '{}', '{"version":0,"data":{}}', '{"version":1,"data":[]}']) {
    await assert.rejects(() => readBackup(new File([invalid], 'backup.json')))
  }
  await assert.rejects(() => readBackup(new File([' '.repeat(20 * 1024 * 1024 + 1)], 'big.json')), /20 МБ/)
})

test('empty sections give a next action without fictitious records', () => {
  const sets = render('setlists', {})
  assert.match(sets, /Подборок пока нет/)
  assert.match(sets, /Создать сет/)
  assert.doesNotMatch(sets, /Пробный/)
  assert.match(render('checklist', {}), /Нет мероприятий/)
  assert.match(render('settings', {}), /Восстановить из копии/)
})

test('set detail is ordered by position and sums track lengths', () => {
  const html = render('setlists', {
    setlists: [{ id: 's1', name: 'Проверочный сет', description: 'Ввод', genre: 'House', mood: 'Лёгкое', audience: 'Взрослые' }],
    tracks: [track, { ...track, id: 'm2', title: 'Сначала', duration_seconds: 91 }],
    setlist_tracks: [{ setlist_id: 's1', track_id: 'm1', position: 1 }, { setlist_id: 's1', track_id: 'm2', position: 0 }],
  })
  assert.match(html, /Длительность: 6:00/)
  assert.ok(html.indexOf('Сначала') < html.indexOf('Пробный'))
  assert.match(html, /Экспорт треков CSV/)
})

test('event checklist displays only attached tasks, with completion and profile timezone', () => {
  const html = render('checklist', {
    settings: { timezone: 'Asia/Tokyo' },
    events: [{ id: 'e1', title: 'Свадьба', start_at: '2027-01-02T10:00:00.000Z' }],
    event_checklists: [{ id: 'c1', event_id: 'e1', template_id: 'p1', name: 'Подготовка' }],
    checklist_items: [
      { id: 'i1', event_checklist_id: 'c1', title: 'Проверить кабель', category: 'Оборудование', position: 0, completed_at: '2027-01-02T01:00:00.000Z' },
      { id: 'i2', template_id: 'p1', title: 'Пункт другого списка', category: 'Музыка', position: 0, completed_at: null },
    ],
  })
  assert.match(html, /Выполнено: 1 из 1/)
  assert.match(html, /Проверить кабель/)
  assert.match(html, /19:00/)
  assert.doesNotMatch(html, /Пункт другого списка/)
})

test('backup reader rejects mismatched extensions and malformed UTF-8',async()=>{
 const good=JSON.stringify({version:1,data:{events:[]}});
 await assert.rejects(()=>readBackup(new File([good],'backup.exe')), /расширением/);
 await assert.rejects(()=>readBackup(new File([new Uint8Array([0xc3,0x28])],'backup.json')), /JSON/);
});
test('user-provided HTML is escaped rather than rendered as markup',()=>{
 const html=render('setlists',{setlists:[{id:'s',name:'<script>alert(1)</script>',description:'<img src=x onerror=alert(1)>'}],tracks:[],setlist_tracks:[]});
 assert.match(html,/&lt;script&gt;/);
 assert.doesNotMatch(html,/<script>alert\(1\)<\/script>/);
 assert.doesNotMatch(html,/<img src=x/);
});
