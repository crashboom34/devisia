import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { readFile } from 'node:fs/promises';
import http from 'node:http';
import path from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';

const [previous, candidate] = process.argv.slice(2);
if (!previous || !candidate) throw new Error('Specify the previous and candidate build directories.');
const children = [];
const loopback = '127.0.0.1';
const portBase = Number(process.env.ROLLBACK_PORT_BASE ?? 3321);
const builds = [previous, candidate].map((dir, index) => ({
  dir: path.resolve(dir), port: portBase + index,
}));
let active = builds[1];
const proxy = http.createServer((req, res) => {
  const routed = active;
  const upstream = http.get({ host: loopback, port: routed.port, path: req.url }, (reply) => {
    res.writeHead(reply.statusCode, { ...reply.headers, 'x-tested-build': routed.id });
    reply.pipe(res);
  });
  upstream.on('error', () => { res.writeHead(502); res.end(); });
});

async function start(build) {
  build.id = (await readFile(path.join(build.dir, '.next/BUILD_ID'), 'utf8')).trim();
  const child = spawn(process.execPath, ['node_modules/next/dist/bin/next', 'start',
    '-H', loopback, '-p', String(build.port)], {
    cwd: build.dir, windowsHide: true, stdio: 'ignore',
    env: { ...process.env, NEXT_TELEMETRY_DISABLED: '1' },
  });
  children.push(child);
  for (let attempt = 0; attempt < 120; attempt++) {
    if (child.exitCode !== null) throw new Error('Next exited before readiness: ' + child.exitCode);
    try {
      const reply = await fetch(`http://${loopback}:${build.port}/auth/login`, {
        signal: AbortSignal.timeout(2500),
      });
      if (reply.ok && /Connexion/i.test(await reply.text())) return;
    } catch { /* Wait for the loopback listener. */ }
    await delay(500);
  }
  throw new Error('Build did not serve its login page.');
}

try {
  await start(builds[0]);
  await start(builds[1]);
  assert.notEqual(builds[0].id, builds[1].id);
  proxy.listen(0, loopback);
  await once(proxy, 'listening');
  const origin = `http://${loopback}:${proxy.address().port}`;
  for (const [label, build, legacyStatus] of [
    ['candidate', builds[1], 307], ['rollback', builds[0], 307], ['recovery', builds[1], 307],
  ]) {
    active = build;
    const login = await fetch(origin + '/auth/login');
    assert.equal(login.headers.get('x-tested-build'), build.id);
    assert.equal(login.status, 200);
    assert.match(await login.text(), /Connexion/i);
    const admin = await fetch(origin + '/admin/ai', { redirect: 'manual' });
    assert.equal(admin.status, 200);
    await admin.arrayBuffer();
    const legacy = await fetch(origin + '/admin/models', { redirect: 'manual' });
    assert.equal(legacy.headers.get('x-tested-build'), build.id);
    assert.equal(legacy.status, legacyStatus);
    if (legacyStatus === 307) {
      const target = new URL(legacy.headers.get('location'), origin);
      assert.equal(target.pathname + target.hash, '/admin/ai#modeles');
    }
    await legacy.arrayBuffer();
    console.log(JSON.stringify({ label, buildId: build.id, login: login.status, admin: admin.status, legacy: legacy.status }));
  }
} finally {
  if (proxy.listening) {
    proxy.closeAllConnections();
    proxy.close();
  }
  for (const child of children) child.kill();
}
