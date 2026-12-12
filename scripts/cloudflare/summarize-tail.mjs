#!/usr/bin/env node
// Summarizes `wrangler tail --format json` output per route: CPU and wall time (ms), outcomes and
// Free-plan breaches (exceededCpu, 1102). Usage: node scripts/cloudflare/summarize-tail.mjs <tail.jsonl> [fromISO] [toISO]
import { readFile } from 'node:fs/promises';

const [path, from, to] = process.argv.slice(2);
if (!path) throw new Error('usage: summarize-tail.mjs <tail.jsonl> [fromISO] [toISO]');
const text = await readFile(path, 'utf8');

// wrangler prints pretty-printed JSON objects back to back: split on balanced braces outside strings.
const events = [];
let depth = 0; let start = -1; let inString = false; let escaped = false;
for (let i = 0; i < text.length; i += 1) {
  const c = text[i];
  if (inString) { if (escaped) escaped = false; else if (c === '\\') escaped = true; else if (c === '"') inString = false; continue; }
  if (c === '"') inString = true;
  else if (c === '{') { if (depth === 0) start = i; depth += 1; }
  else if (c === '}') { depth -= 1; if (depth === 0) events.push(JSON.parse(text.slice(start, i + 1))); }
}

const fromMs = from ? Date.parse(from) : -Infinity;
const toMs = to ? Date.parse(to) : Infinity;
const UUID = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/g;
const stats = (values) => {
  const sorted = [...values].sort((a, b) => a - b);
  const at = (q) => sorted[Math.min(sorted.length - 1, Math.ceil(q * sorted.length) - 1)];
  return { n: sorted.length, p50: at(0.5), p95: at(0.95), max: sorted.at(-1) };
};

const routes = new Map();
for (const event of events) {
  if (event.eventTimestamp < fromMs || event.eventTimestamp > toMs) continue;
  const url = event.event?.request?.url;
  if (!url) continue;
  const parsed = new URL(url);
  const key = `${event.event.request.method} ${parsed.pathname.replace(UUID, '[id]')}${parsed.searchParams.get('view') ? `?view=${parsed.searchParams.get('view')}` : ''}`;
  const route = routes.get(key) || { cpu: [], wall: [], outcomes: {}, statuses: {}, exceptions: 0 };
  route.cpu.push(event.cpuTime ?? NaN);
  route.wall.push(event.wallTime ?? NaN);
  route.outcomes[event.outcome] = (route.outcomes[event.outcome] || 0) + 1;
  const status = event.event?.response?.status ?? 'none';
  route.statuses[status] = (route.statuses[status] || 0) + 1;
  route.exceptions += event.exceptions?.length || 0;
  routes.set(key, route);
}

const result = {};
let breaches = 0;
for (const [key, route] of [...routes].sort()) {
  const exceeded = (route.outcomes.exceededCpu || 0) + (route.statuses[1102] || 0);
  breaches += exceeded;
  result[key] = { cpuMs: stats(route.cpu), wallMs: stats(route.wall), outcomes: route.outcomes, statuses: route.statuses, exceptions: route.exceptions, exceeded };
}
console.log(JSON.stringify({ events: events.length, window: { from: from || null, to: to || null }, breaches, routes: result }, null, 2));
