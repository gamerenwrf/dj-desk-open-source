import { spawn, spawnSync } from 'node:child_process';
import { randomBytes, createHash } from 'node:crypto';
import { mkdtempSync, cpSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createServer } from 'node:net';
import { fileURLToPath } from 'node:url';
import assert from 'node:assert/strict';

const root = fileURLToPath(new URL('../', import.meta.url));
const wrangler = join(root, 'node_modules', 'wrangler', 'bin', 'wrangler.js');
const check = process.argv.includes('--check');
const probe = createServer();
await new Promise((resolve, reject) => {
  probe.once('error', reject);
  probe.listen(0, '127.0.0.1', resolve);
});
const port = String(probe.address().port);
await new Promise((resolve, reject) => probe.close(error => error ? reject(error) : resolve()));
const origin = 'http://127.0.0.1:' + port;
const dir = mkdtempSync(join(tmpdir(), 'dj-desk-demo-'));
const state = join(dir, 'state');
const password = randomBytes(32).toString('hex');
const secret = randomBytes(32).toString('hex');
const env = { ...process.env, WRANGLER_SEND_METRICS: 'false' };
for (const name of Object.keys(env)) {
  if (/^(?:CLOUDFLARE_|CF_|DJ_)/.test(name)) delete env[name];
}
let server;
let stopping = false;
function run(args, cwd = dir) {
  const result = spawnSync(process.execPath, args, { cwd, env, stdio: 'inherit' });
  if (result.status !== 0) throw new Error('Local command failed: ' + args[0]);
}
function stop() { if (server && !stopping) { stopping = true; server.kill('SIGTERM'); } }
process.once('SIGINT', stop);
process.once('SIGTERM', stop);
try {
  if (!process.env.npm_execpath) throw new Error('Run this demo with npm run demo or npm run demo:check.');
  run([process.env.npm_execpath, 'run', 'build'], root);
  cpSync(join(root, 'dist'), join(dir, 'dist'), { recursive: true });
  cpSync(join(root, 'migrations'), join(dir, 'migrations'), { recursive: true });
  writeFileSync(join(dir, 'wrangler.jsonc'), JSON.stringify({
    name: 'dj-desk-disposable-demo', compatibility_date: '2026-12-01',
    pages_build_output_dir: './dist',
    d1_databases: [{ binding: 'DB', database_name: 'dj-desk-demo', database_id: '00000000-0000-4000-8000-000000000099', migrations_dir: 'migrations' }]
  }));
  writeFileSync(join(dir, '.dev.vars'), 'DJ_PASSWORD_SHA256=' + createHash('sha256').update(password).digest('hex') + '\nDJ_SESSION_SECRET=' + secret + '\n', { mode: 0o600 });
  run([wrangler, 'd1', 'migrations', 'apply', 'DB', '--local', '--persist-to', state]);
  run([wrangler, 'd1', 'execute', 'DB', '--local', '--persist-to', state, '--file', join(root, 'demo', 'seed.sql')]);
  server = spawn(process.execPath, [wrangler, 'pages', 'dev', 'dist', '--ip', '127.0.0.1', '--port', port, '--persist-to', state, '--show-interactive-dev-session=false'], { cwd: dir, env, stdio: 'inherit' });
  const done = new Promise((resolve, reject) => {
    server.once('error', reject);
    server.once('exit', (code, signal) => resolve({ code, signal }));
  });
  let ready = false;
  for (let i = 0; i < 80 && !stopping && server.exitCode === null; i++) {
    try {
      const r = await fetch(origin + '/api/data', { signal: AbortSignal.timeout(1000) });
      if (r.status === 401) {
        const login = await fetch(origin + '/api/login', { method: 'POST', headers: { Origin: origin, 'Content-Type': 'application/json' }, body: JSON.stringify({ password }) });
        if (login.ok) {
          const cookie = login.headers.get('set-cookie').split(';')[0];
          const response = await fetch(origin + '/api/data', { headers: { Cookie: cookie } });
          const data = await response.json();
          assert.equal(response.status, 200);
          assert.equal(data.settings.brand_name, 'DJ DESK DEMO');
          assert.equal(data.events.length, 2);
          assert.equal(data.events.find(e => e.id === 'demo-gig-1').due_kopecks, 800000);
          assert.equal(data.setlist_tracks.length, 2);
          if (check) {
            for (let j = 0; j < 7; j++) {
              const bad = await fetch(origin + '/api/login', {method:'POST', headers:{Origin:origin,'Content-Type':'application/json'},body:JSON.stringify({password:'incorrect-demo-token'})});
              assert.equal(bad.status,401);
            }
            const blocked = await fetch(origin + '/api/login', {method:'POST',headers:{Origin:origin,'Content-Type':'application/json'},body:JSON.stringify({password})});
            assert.equal(blocked.status,429);
            assert.ok(Number(blocked.headers.get('Retry-After'))>0);
            assert.equal((await fetch(origin + '/api/data',{headers:{Cookie:cookie}})).status,200);
          }

          ready = true;
          break;
        }
      }
    } catch (error) { if (error instanceof assert.AssertionError) throw error; }
    await new Promise(resolve => setTimeout(resolve, 250));
  }
  if (!ready) throw new Error('Demo did not start or port ' + port + ' is occupied.');
  if (check) { console.log('PASS isolated demo: protected API, sample ledger, setlist order, login rate limit'); stop(); }
  else console.log('\nDemo URL: ' + origin + '\nTemporary password: ' + password + '\nCtrl+C to stop and discard the demo.\n');
  const result = await done;
  if (!stopping && result.code !== 0) throw new Error('Demo server stopped unexpectedly');
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
  stop();
} finally {
  if (server && server.exitCode === null && server.signalCode === null) {
    await new Promise(resolve => server.once('exit', resolve));
  }
  rmSync(dir, { recursive: true, force: true });
}
