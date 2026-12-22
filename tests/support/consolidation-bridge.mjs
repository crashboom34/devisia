// Auth and PostgREST stand-in over a disposable PostgreSQL database, shared by the V2.6 browser
// tests. Every request acts as `authenticated` for the person who holds the session: rights, RLS,
// column privileges and RPC are the real ones. Only the transport is replaced.
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import http from 'node:http';

export const ADMIN = '13700000-0000-4000-8000-000000000001';
export const BUSINESS = '13700000-0000-4000-8000-000000000003'; // the organization shares its owner's id
export const MEMBER = '13700000-0000-4000-8000-000000000005';

const encode = (value) => Buffer.from(JSON.stringify(value)).toString('base64url');
const makeJwt = (payload) => `${encode({ alg: 'none', typ: 'JWT' })}.${encode(payload)}.test`;
export const anonKey = makeJwt({ role: 'anon', iss: 'supabase-demo' });
export function sessionOf(id, email) {
  const token = makeJwt({ sub: id, role: 'authenticated', exp: 4_102_444_800 });
  const user = { id, email, role: 'authenticated', aud: 'authenticated' };
  return { access_token: token, refresh_token: 'refresh', expires_in: 2_000_000_000, expires_at: 4_102_444_800, token_type: 'bearer', user };
}

const TABLES = new Set(['projects', 'estimates', 'organizations', 'organization_members', 'project_refinements', 'jobs', 'job_cost_entries',
  'job_change_orders', 'job_performance_snapshots', 'job_cost_catalog', 'time_entries', 'employees', 'quote_classifications']);
const EMBEDS = {
  'jobs.job_budget_snapshots': (columns, filter) => `(select coalesce(jsonb_agg(to_jsonb(x)),'[]') from (select ${columns} from public.job_budget_snapshots s where s.job_id = t.id ${filter}) x)`,
  'time_entries.employees': (columns) => `(select to_jsonb(x) from (select ${columns} from public.employees s where s.id = t.employee_id) x)`,
};
const NAMES = /^[a-z_,]+$/;

export function createBridge({ database, appOrigin, apiPort, sessions, functions = {}, onRequest }) {
  assert(/^devisia137_[a-z0-9_]+_consolidation$/.test(database), 'CONSOLIDATION_DB must name a disposable consolidation database');
  const apiOrigin = `http://127.0.0.1:${apiPort}`;
  const byToken = new Map(sessions.map((session) => [`Bearer ${session.access_token}`, session.user]));
  const control = { failNextSave: false, requests: [], responses: [], recordResponses: false };

  function psql(sql) {
    return new Promise((resolve, reject) => {
      const child = execFile(process.env.COMMERCIAL_PSQL || 'psql', [
        '-X', '-qAt', '-w', '-v', 'ON_ERROR_STOP=1', '-v', 'VERBOSITY=verbose', '-h', '127.0.0.1', '-p', process.env.PGPORT || '55457', '-U', 'postgres', '-d', database,
      ], { windowsHide: true, encoding: 'utf8', timeout: 30_000, maxBuffer: 16 * 1024 * 1024, env: { ...process.env, PGCLIENTENCODING: 'UTF8' } },
      (error, stdout, stderr) => {
        if (!error) return resolve(stdout.trim());
        const [, code, message] = stderr.match(/ERR\w*:\s+([0-9A-Z]{5}):\s+(.*)/) ?? [null, 'XX000', stderr || error.message];
        reject(Object.assign(new Error(message.trim()), { code }));
      });
      child.stdin.end(sql);
    });
  }
  const literal = (value) => `convert_from(decode('${Buffer.from(String(value)).toString('hex')}','hex'),'UTF8')`;
  const asActor = (actor, sql) => `set role authenticated; set request.jwt.claims='{"sub":"${actor}","role":"authenticated"}'; ${sql}`;
  const query = async (sql) => JSON.parse(await psql(sql) || 'null');

  const signatures = new Map();
  async function callRpc(name, args, actor) {
    assert(/^[a-z_]+$/.test(name));
    const keys = Object.keys(args ?? {}).sort();
    const cacheKey = `${name}(${keys})`;
    if (!signatures.has(cacheKey)) {
      const overloads = await query(`select coalesce(jsonb_agg(jsonb_build_object('set',p.proretset,'required',p.pronargs-p.pronargdefaults,'types',coalesce((
          select jsonb_object_agg(a.name, format_type(a.type,null)) from unnest(p.proargnames[1:p.pronargs], p.proargtypes::oid[]) a(name,type)),'{}'))),'[]')
        from pg_proc p where p.pronamespace='public'::regnamespace and p.proname='${name}';`);
      const match = overloads.find(({ types, required }) => keys.every((key) => key in types) && keys.length >= required);
      if (!match) throw Object.assign(new Error(`Could not find the function public.${name}(${keys})`), { code: 'PGRST202' });
      signatures.set(cacheKey, match);
    }
    const { set, types } = signatures.get(cacheKey);
    const values = keys.map((key) => {
      const value = args[key];
      return `${key} => ${value === null ? 'null' : literal(typeof value === 'object' ? JSON.stringify(value) : value)}::${types[key]}`;
    }).join(', ');
    return query(asActor(actor, set
      ? `select coalesce(jsonb_agg(to_jsonb(r)),'[]') from public.${name}(${values}) r;`
      : `select to_jsonb(public.${name}(${values}));`));
  }

  function condition(column, value) {
    if (value.startsWith('eq.')) return `${column}::text = ${literal(value.slice(3))}`;
    if (value.startsWith('neq.')) return `${column}::text <> ${literal(value.slice(4))}`;
    if (value.startsWith('in.(')) return `${column}::text in (${value.slice(4, -1).split(',').map((part) => literal(part.replace(/^"|"$/g, ''))).join(',')})`;
    if (value === 'is.null') return `${column} is null`;
    throw new Error(`Unsupported filter ${column}=${value}`);
  }
  function parse(url, table) {
    const embeds = [];
    const select = (url.searchParams.get('select') ?? '*').replace(/\s/g, '').replace(/([a-z_]+)\(([a-z_,]+)\),?/g, (_all, relation, columns) => {
      const build = EMBEDS[`${table}.${relation}`];
      assert(build, `Unsupported embed ${table}.${relation}`);
      const nested = [...url.searchParams].filter(([key]) => key.startsWith(`${relation}.`))
        .map(([key, value]) => `and ${condition(`s.${key.slice(relation.length + 1)}`, value)}`).join(' ');
      embeds.push(`${build(columns, nested)} as ${relation}`);
      return '';
    }).replace(/,$/, '');
    assert(select === '*' || NAMES.test(select), `Unsupported select ${select}`);
    const clauses = [];
    for (const [column, value] of url.searchParams) {
      if (['select', 'order', 'limit', 'offset', 'columns'].includes(column) || column.includes('.')) continue;
      assert(/^[a-z_]+$/.test(column), `Unsupported filter ${column}`);
      clauses.push(condition(`t.${column}`, value));
    }
    const order = url.searchParams.get('order')?.split(',').map((part) => {
      const [column, direction] = part.split('.');
      assert(/^[a-z_]+$/.test(column));
      return `t.${column}${direction === 'desc' ? ' desc' : ''}`;
    }).join(', ');
    const limit = Number(url.searchParams.get('limit'));
    return {
      columns: [select === '*' ? 't.*' : select.split(',').map((name) => `t.${name}`).join(','), ...embeds].join(','),
      plainColumns: select,
      where: clauses.length ? `where ${clauses.join(' and ')}` : '',
      tail: `${order ? ` order by ${order}` : ''}${limit ? ` limit ${limit}` : ''}`,
    };
  }

  const cors = {
    'access-control-allow-origin': appOrigin,
    'access-control-allow-headers': 'accept, accept-profile, authorization, apikey, cache-control, content-profile, content-type, prefer, range, range-unit, x-client-info, x-retry-count',
    'access-control-allow-methods': 'GET, POST, PATCH, DELETE, OPTIONS',
    'access-control-expose-headers': 'content-range',
  };
  const server = http.createServer(async (request, response) => {
    const url = new URL(request.url, apiOrigin);
    const send = (status, body) => {
      const text = body === undefined ? '' : JSON.stringify(body);
      if (control.recordResponses && request.method !== 'OPTIONS') control.responses.push({ path: `${request.method} ${url.pathname}`, status, text });
      response.writeHead(status, { ...cors, 'content-type': 'application/json' });
      response.end(text);
    };
    if (request.method === 'OPTIONS') return send(204);
    const chunks = [];
    for await (const chunk of request) chunks.push(chunk);
    const body = chunks.length ? JSON.parse(Buffer.concat(chunks).toString('utf8')) : null;
    control.requests.push(`${request.method} ${url.pathname}`);
    onRequest?.(request.method, url);
    try {
      const user = byToken.get(request.headers.authorization);
      if (!user) return send(401, { message: 'invalid token' });
      if (url.pathname === '/auth/v1/user') return send(200, user);
      if (url.pathname.startsWith('/functions/v1/')) {
        const handler = functions[url.pathname.slice('/functions/v1/'.length)];
        const [status, answer] = handler ? handler(request.method, body) : [404, { code: 'NOT_FOUND', message: 'Requested function was not found' }];
        return send(status, answer);
      }
      if (url.pathname.startsWith('/rest/v1/rpc/')) return send(200, await callRpc(url.pathname.split('/').pop(), body ?? {}, user.id));
      const table = url.pathname.split('/').pop();
      if (!TABLES.has(table)) return send(200, []);
      const single = String(request.headers.accept ?? '').includes('vnd.pgrst.object');
      const { columns, plainColumns, where, tail } = parse(url, table);
      let rows;
      if (request.method === 'GET') {
        rows = await query(asActor(user.id, `select coalesce(jsonb_agg(to_jsonb(r)),'[]') from (select ${columns} from public.${table} t ${where}${tail}) r;`));
      } else if (request.method === 'PATCH') {
        if (table === 'estimates' && control.failNextSave) {
          control.failNextSave = false;
          return send(400, { code: 'XX000', message: 'Service momentanément indisponible' });
        }
        const fields = Object.keys(body);
        assert(fields.every((name) => /^[a-z_]+$/.test(name)));
        const returned = url.searchParams.has('select') ? plainColumns : '1 as updated';
        rows = await query(asActor(user.id, `with changed as (update public.${table} t set (${fields}) =
          (select ${fields} from jsonb_populate_record(null::public.${table}, ${literal(JSON.stringify(body))}::jsonb)) ${where} returning ${returned})
          select coalesce(jsonb_agg(to_jsonb(changed)),'[]') from changed;`));
      } else return send(405, { message: request.method });
      if (!single) return send(200, rows);
      return rows.length === 1 ? send(200, rows[0]) : send(406, { code: 'PGRST116', message: `${rows.length} rows` });
    } catch (error) {
      if (!control.recordResponses) console.error(`Bridge ${request.method} ${url.pathname}: ${error.code ?? ''} ${error.message}`);
      return send(error.code === '42501' ? 403 : error.code === 'PGRST202' ? 404 : 400, { code: error.code, message: error.message });
    }
  });

  return {
    apiOrigin, control, psql, literal, asActor, query, callRpc,
    listen: () => new Promise((resolve, reject) => { server.once('error', reject); server.listen(apiPort, '127.0.0.1', resolve); }),
    close: () => { server.close(); server.closeAllConnections(); },
  };
}

/** Opens the three beta features for the Business organization with the audited commercial RPC, and one assembly. */
export async function openPilotFeatures({ callRpc }, reason) {
  const features = ['library_assemblies', 'quote_gap_review', 'quote_pdf_import'];
  for (const change of [...features.map((feature) => ({ type: 'mode', feature_key: feature, mode: 'beta' })),
    { type: 'override', organization_id: BUSINESS, feature_keys: features, effect: 'allow' }]) {
    const { token } = await callRpc('preview_commercial_change_admin', { p_change: change }, ADMIN);
    await callRpc('apply_commercial_change_admin', { p_change: change, p_token: token, p_reason: reason }, ADMIN);
  }
  const library = await callRpc('list_quote_assemblies', { p_organization_id: BUSINESS }, BUSINESS);
  if (!library.some((item) => item.name === 'Peinture murs')) {
    await callRpc('save_quote_assembly', { p_organization_id: BUSINESS, p_assembly_id: null, p_expected_version: null, p_name: 'Peinture murs', p_description: '', p_unit: 'm²',
      p_unit_price_ht: 32, p_tva_percent: 10, p_material_cost: 8, p_labor_minutes: 20, p_hourly_cost: 36, p_price_source: null, p_price_observed_on: null }, BUSINESS);
  }
}
