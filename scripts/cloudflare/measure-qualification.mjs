#!/usr/bin/env node
// Load generator for the Cloudflare Workers Free qualification (docs/operations/DEVIZIA_CLOUDFLARE_FREE.md § 5).
// Sends 20 sequential then 10 concurrent requests per critical route to the gated qualification Worker,
// with synthetic data of the Supabase isolat only. CPU time is read from `wrangler tail --format json`
// (scripts/cloudflare/summarize-tail.mjs); this script records HTTP statuses, latency and the time window.
// Inputs (environment, never arguments): QUAL_GATE_PASSWORD, QA_SUPABASE_ANON_KEY, QA_PILOT_EMAIL,
// QA_PILOT_PASSWORD. Usage: node scripts/cloudflare/measure-qualification.mjs <receipt.json> [sequential] [concurrent]
import assert from 'node:assert/strict';
import { writeFile } from 'node:fs/promises';

const REF = 'vibvekzkhadsiabfvhkp';
assert.notEqual(REF, 'fwuwzoxanrmsobwfnbxe', 'Production refused');
const APP = new URL('https://devisia-qualification.piecolorama.workers.dev/');
const SUPABASE = new URL(`https://${REF}.supabase.co/`);
const PILOT_PROJECT = '1a353f3b-ef51-4dcb-bbb8-74fd973cdc8a';
const WITNESS_PROJECT = 'aa4cf625-be76-4671-8a56-bfddd3a77d78';
const [receiptPath, sequentialArg = '20', concurrentArg = '10', routeFilter = ''] = process.argv.slice(2);
assert.ok(receiptPath, 'usage: measure-qualification.mjs <receipt.json> [sequential] [concurrent] [route label regex]');
const SEQUENTIAL = Number(sequentialArg);
const CONCURRENT = Number(concurrentArg);
for (const name of ['QUAL_GATE_PASSWORD', 'QA_SUPABASE_ANON_KEY', 'QA_PILOT_EMAIL', 'QA_PILOT_PASSWORD']) {
  assert.ok(process.env[name], `${name} missing`);
}

async function call(base, path, init = {}) {
  const url = new URL(path, base);
  assert.ok(url.origin === APP.origin || url.origin === SUPABASE.origin, 'Requests stay on the qualification Worker or the isolate');
  const started = performance.now();
  const response = await fetch(url, { redirect: 'manual', signal: AbortSignal.timeout(60_000), ...init });
  const body = await response.arrayBuffer();
  return { status: response.status, ms: performance.now() - started, bytes: body.byteLength, headers: response.headers, body };
}

// Gate cookie (Basic once, then the signed HttpOnly cookie like a browser).
const basic = Buffer.from(`qualification:${process.env.QUAL_GATE_PASSWORD}`, 'utf8').toString('base64');
const opened = await call(APP, '/health', { headers: { authorization: `Basic ${basic}` } });
assert.equal(opened.status, 200, `gate: HTTP ${opened.status}`);
const gateCookie = (opened.headers.get('set-cookie') || '').split(';')[0];
assert.match(gateCookie, /=\d+\./, 'gate cookie missing');

// Synthetic pilot session on the isolate (public key only).
const login = await call(SUPABASE, '/auth/v1/token?grant_type=password', {
  method: 'POST',
  headers: { apikey: process.env.QA_SUPABASE_ANON_KEY, 'content-type': 'application/json' },
  body: JSON.stringify({ email: process.env.QA_PILOT_EMAIL, password: process.env.QA_PILOT_PASSWORD }),
});
assert.equal(login.status, 200, `pilot login: HTTP ${login.status}`);
const token = JSON.parse(Buffer.from(login.body).toString('utf8')).access_token;
assert.ok(token, 'pilot token missing');

const page = (path) => ({ path, headers: { cookie: gateCookie } });
const api = (project, view) => ({
  path: `/api/projects/${project}/plans${view ? `?view=${view}` : ''}`,
  headers: { cookie: gateCookie, authorization: `Bearer ${token}` },
});
const routes = {
  'page /': page('/'),
  'page /pricing': page('/pricing'),
  'page /features': page('/features'),
  'page /auth/login': page('/auth/login'),
  'page /demo/plans': page('/demo/plans'),
  'page /health': page('/health'),
  'page /dashboard': page('/dashboard'),
  'page /project/[id]': page(`/project/${PILOT_PROJECT}`),
  'page /admin/ai': page('/admin/ai'),
  'api plans capability': api(PILOT_PROJECT, 'capability'),
  'api plans scan-status': api(PILOT_PROJECT, 'scan-status'),
  'api plans snapshot': api(PILOT_PROJECT),
  'api plans other company': api(WITNESS_PROJECT, 'capability'),
  'api plans anonymous': { path: `/api/projects/${PILOT_PROJECT}/plans?view=capability`, headers: { cookie: gateCookie } },
};

const summary = (values) => {
  const sorted = [...values].sort((a, b) => a - b);
  const at = (q) => sorted[Math.min(sorted.length - 1, Math.ceil(q * sorted.length) - 1)];
  return { n: sorted.length, p50: +at(0.5).toFixed(1), p95: +at(0.95).toFixed(1), max: +sorted.at(-1).toFixed(1) };
};

const receipt = { target: APP.origin, isolate: REF, startedAt: new Date().toISOString(), sequential: SEQUENTIAL, concurrent: CONCURRENT, routes: {} };
const selected = new RegExp(routeFilter);
for (const [label, route] of Object.entries(routes)) {
  if (!selected.test(label)) continue;
  const samples = [];
  for (let i = 0; i < SEQUENTIAL; i += 1) samples.push(await call(APP, route.path, { headers: route.headers }));
  samples.push(...await Promise.all(Array.from({ length: CONCURRENT }, () => call(APP, route.path, { headers: route.headers }))));
  const statuses = {};
  for (const sample of samples) statuses[sample.status] = (statuses[sample.status] || 0) + 1;
  receipt.routes[label] = { path: route.path, statuses, latencyMs: summary(samples.map((s) => s.ms)), bytes: samples[0].bytes };
  console.log(label, JSON.stringify(statuses), JSON.stringify(receipt.routes[label].latencyMs));
}
receipt.finishedAt = new Date().toISOString();
await writeFile(receiptPath, `${JSON.stringify(receipt, null, 2)}\n`);
