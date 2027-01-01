/// <reference types="@cloudflare/workers-types" />
import type { Secrets } from './auth';
const seconds = 600;
const perSource = 8;
const total = 120;

export async function loginAttempt(db:D1Database, secrets:Secrets, request:Request, stamp=Date.now()) {
  const now = Math.floor(stamp / 1000);
  const window = now - now % seconds;
  // Cloudflare supplies this header for direct client traffic. Do not trust
  // X-Forwarded-For. Missing/malformed addresses share a conservative bucket.
  const value = request.headers.get('CF-Connecting-IP')?.trim() ?? '';
  const source = /^[0-9a-f:.]{1,64}$/i.test(value) ? value.toLowerCase() : 'unknown';
  const enc = new TextEncoder();
  const key = await crypto.subtle.importKey('raw', enc.encode(secrets.DJ_SESSION_SECRET ?? ''), {name:'HMAC', hash:'SHA-256'}, false, ['sign']);
  const digest = await crypto.subtle.sign('HMAC', key, enc.encode('login-limit-v1:' + window + ':' + source));
  const bucket = Array.from(new Uint8Array(digest), b=>b.toString(16).padStart(2,'0')).join('');
  // A single atomic upsert enforces the per-bucket and aggregate quotas,
  // even when concurrent requests reach separate Worker instances.
  const out = await db.batch([
    db.prepare('DELETE FROM login_rate_limits WHERE window_start < ?').bind(window),
    db.prepare(`INSERT INTO login_rate_limits(window_start,bucket,attempts)
      SELECT ?,?,1 WHERE (SELECT COALESCE(SUM(attempts),0) FROM login_rate_limits WHERE window_start=?) < ?
      ON CONFLICT(window_start,bucket) DO UPDATE SET attempts=attempts+1 WHERE attempts < ?`)
      .bind(window,bucket,window,total,perSource)
  ]);
  return { allowed: (out[1]?.meta.changes ?? 0) === 1, retryAfter: Math.max(1,window+seconds-now) };
}
