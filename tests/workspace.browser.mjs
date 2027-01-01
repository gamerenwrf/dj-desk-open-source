/*
 * Isolated interaction test with an in-memory DJ Desk API fixture.
 * Run with a directory containing playwright-core and @sparticuz/chromium:
 * DJ_BROWSER_PATH=/tmp/dj-browser node tests/workspace.browser.mjs
 */
import { strict as assert } from 'node:assert'
import { createServer } from 'node:http'
import { createRequire } from 'node:module'
import { basename, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { build } from 'esbuild'

const require = createRequire(join(process.env.DJ_BROWSER_PATH ?? '/tmp/dj-browser', 'package.json'))
const { chromium } = require('playwright-core')
const bundledChromium = (await import(require.resolve('@sparticuz/chromium'))).default
const base = fileURLToPath(new URL('../', import.meta.url))
const { outputFiles } = await build({
  absWorkingDir: base, bundle: true, write: false, format: 'esm', jsx: 'automatic', outdir: '/tmp/dj-workspace-test-build',
  stdin: { loader: 'tsx', resolveDir: base, contents: `
    import { useEffect, useState } from 'react'
    import { createRoot } from 'react-dom/client'
    import { WorkspacePages } from './src/workspace-pages'
    function Harness(){
      const [snapshot, set] = useState(null)
      const refresh = async () => { const r = await fetch('/api/data'); set(await r.json()) }
      useEffect(() => { void refresh() }, [])
      return snapshot && <WorkspacePages page={location.pathname.slice(1) || 'setlists'} snapshot={snapshot} refresh={refresh}/>
    }
    createRoot(document.getElementById('root')).render(<Harness/>)
  ` },
})
const assets = new Map(outputFiles.map(o => ['/' + basename(o.path), o.contents]))
const { js, css } = Object.fromEntries([...assets.keys()].map(p => [p.split('.').at(-1), p]))
const snap = {
  tracks: [{ id: 'm1', title: 'Пробный, "Трек"', artist: 'Артист', bpm: 132, genre: 'House', musical_key: '8A', duration_seconds: 269, notes: '' }],
  setlists: [], setlist_tracks: [], contacts: [], financial_transactions: [], event_contacts: [],
  events: [{ id: 'e1', title: 'Свадьба', start_at: '2027-01-02T10:00:00.000Z' }],
  checklist_items: [], checklist_templates: [], event_checklists: [],
  settings: { brand_name: 'DJ', dj_name: 'DJ', timezone: 'Europe/Moscow', locale: 'ru-RU', currency: 'RUB', compact: 0 },
}
const history = []
const reply = (res, data, status = 200) => res.writeHead(status, { 'content-type': 'application/json' }).end(JSON.stringify(data))
const server = createServer(async (req, res) => {
  const match = req.url.match(/^\/api\/(\w+)(?:\/([\w-]+))?(?:\/(\w+))?$/)
  if (match) {
    const [, resource, id, subroute] = match
    const chunks = []
    for await (const chunk of req) chunks.push(chunk)
    const raw = Buffer.concat(chunks).toString('utf8')
    const body = raw ? JSON.parse(raw) : {}
    if (req.method !== 'GET') history.push({ resource, id, subroute, method: req.method, body })
    if (resource === 'data') return reply(res, snap)
    if (resource === 'backup') return reply(res, { version: 1, data: snap })
    if (resource === 'restore' && id === 'start' && body.confirm === 'ВОССТАНОВИТЬ') return reply(res, { id: 'restore-browser-fixture' }, 201)
    if (resource === 'restore' && ['part', 'finish'].includes(id) && body.id === 'restore-browser-fixture') return reply(res, { ok: true })
    if (resource === 'settings' && req.method === 'PATCH') { Object.assign(snap.settings, body); return reply(res, { ok: true }) }
    if (!Array.isArray(snap[resource])) return reply(res, { error: 'Это не ресурс тестовой системы' }, 404)
    if (subroute === 'tracks' && req.method === 'PUT') {
      snap.setlist_tracks = snap.setlist_tracks.filter(row => row.setlist_id !== id)
      snap.setlist_tracks.push(...body.track_ids.map((track_id, position) => ({ setlist_id: id, track_id, position })))
      return reply(res, { ok: true })
    }
    if (req.method === 'POST') {
      const row = { ...body, id: 'test-' + history.length }
      snap[resource].push(row)
      if (resource === 'event_checklists' && row.template_id) {
        const copy = snap.checklist_items.filter(x => x.template_id === row.template_id).map((x, i) => ({ ...x, id: row.id + '-' + i, template_id: null, event_checklist_id: row.id, completed_at: null }))
        snap.checklist_items.push(...copy)
      }
      return reply(res, { id: row.id }, 201)
    }
    if (req.method === 'PATCH') {
      Object.assign(snap[resource].find(row => row.id === id), body)
      return reply(res, { id })
    }
    if (req.method === 'DELETE' && body.confirm) {
      snap[resource] = snap[resource].filter(row => row.id !== id)
      return reply(res, { ok: true })
    }
    return reply(res, { error: 'Неподдерживаемая тестовая операция' }, 405)
  }
  if (assets.has(req.url)) {
    res.writeHead(200, { 'content-type': req.url.endsWith('.js') ? 'application/javascript' : 'text/css' }).end(assets.get(req.url))
    return
  }
  res.writeHead(200, { 'content-type': 'text/html;charset=utf-8' }).end(`<!doctype html><meta name="viewport" content="width=device-width, initial-scale=1"><style>body{margin:0;padding:12px;background:#101016;font-family:system-ui;box-sizing:border-box}*,*:before,*:after{box-sizing:border-box}</style><link rel="stylesheet" href="${css}"><div id="root"></div><script type="module" src="${js}"></script>`)
})
await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
let browser
try {
  const home = 'http://127.0.0.1:' + server.address().port
  browser = await chromium.launch({ executablePath: await bundledChromium.executablePath(), args: bundledChromium.args.filter(value => !['--single-process','--disable-web-security'].includes(value)), headless: true })
  const page = await browser.newPage({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 3, acceptDownloads: true })
  const errors = []
  page.on('pageerror', e => errors.push(e.message))
  const button = name => page.getByRole('button', { name, exact: true })
  const form = () => page.getByRole('dialog')
  const save = () => form().getByRole('button', { name: 'Сохранить', exact: true }).click()
  async function noHorizontalScroll() { assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), true) }

  await page.goto(home + '/setlists')
  await button('Новый сет').click()
  await form().getByLabel('Название', { exact: true }).fill('Сет на свадьбу')
  await save()
  await page.getByRole('heading', { name: 'Сет на свадьбу' }).waitFor()
  await button('Из библиотеки').click()
  await form().getByRole('checkbox', { name: /Пробный/ }).check()
  await form().getByRole('button', { name: 'Добавить выбранные' }).click()
  await page.getByText('Длительность: 4:29').waitFor()
  await noHorizontalScroll()
  const csv = page.waitForEvent('download')
  await button('CSV').click()
  assert.match((await csv).suggestedFilename(), /\.csv$/)
  await button('Убрать из сета: Пробный, "Трек"').click()
  await form().getByRole('button', { name: 'Отмена' }).click()
  await page.getByText('Длительность: 4:29').waitFor()

  await page.goto(home + '/checklist')
  await button('Шаблоны').click()
  await button('Новый шаблон').click()
  await form().getByLabel('Название').fill('Рабочий шаблон')
  await save()
  await button('Задача').click()
  await form().getByLabel('Задача').fill('Проверить кабель')
  await form().getByLabel('Категория').fill('Оборудование')
  await save()
  await page.getByText('Проверить кабель').waitFor()
  await button('Мероприятия').click()
  await page.getByRole('button', { name: 'Создать чек-лист', exact: true }).first().click()
  await form().getByLabel('Шаблон').selectOption({ label: 'Рабочий шаблон' })
  await save()
  await page.getByRole('checkbox', { name: 'Проверить кабель' }).check()
  await page.getByText('Выполнено: 1 из 1').waitFor()
  await noHorizontalScroll()

  await page.goto(home + '/settings')
  await page.getByLabel('Часовой пояс').selectOption('Asia/Tokyo')
  await button('Сохранить настройки').click()
  await page.getByText('Настройки сохранены.').waitFor()
  const download = page.waitForEvent('download')
  await button('Скачать JSON').click()
  assert.match((await download).suggestedFilename(), /\.json$/)
  await page.getByLabel('Файл для восстановления').setInputFiles({ name: 'test.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify({ version: 1, data: {...snap, tracks:Array.from({length:5000},(_,i)=>({id:'s'+i,title:'Тест '+i+' '+ 'п'.repeat(100),artist:'Артист'}))} })) })
  await button('Восстановить из копии').click()
  await form().getByLabel('Введи ВОССТАНОВИТЬ для подтверждения').fill('нет')
  await form().getByRole('button', { name: 'Восстановить', exact: true }).click()
  await form().getByRole('alert').waitFor()
  assert.equal(history.some(x => x.resource === 'restore'), false)
  await form().getByLabel('Введи ВОССТАНОВИТЬ для подтверждения').fill('ВОССТАНОВИТЬ')
  await form().getByRole('button', { name: 'Восстановить', exact: true }).click()
  await page.getByText('Восстановление завершено.').waitFor()
  await noHorizontalScroll()
  assert.deepEqual(errors, [])
  assert.equal(snap.settings.timezone, 'Asia/Tokyo')
  assert.equal(history.filter(x => x.resource === 'restore' && x.id === 'finish').length, 1)
  assert.equal(history.filter(x => x.resource === 'restore' && x.id === 'part' && x.body.target === 'tracks').reduce((n,x)=>n+x.body.rows.length,0),5000)
  console.log('Workspace browser: iPhone-sized navigation, forms, downloads, confirm/restore, no overflow — PASS')
} finally {
  await browser?.close()
  await new Promise(resolve => server.close(resolve))
}
