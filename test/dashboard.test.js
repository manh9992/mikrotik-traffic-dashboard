const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { EventEmitter } = require('node:events');
const { Store, atomicWrite } = require('../lib/store');
const { validateConfig, mergeConfig } = require('../lib/config');
const { dayKey, applySample, getToday, getHourly, getHistory } = require('../lib/traffic');
const { SnmpClient, OID } = require('../lib/snmp');
const { Reporter, sendTelegram, buildReport } = require('../lib/reports');
const { KB_PER_GB, formatTraffic, formatLargeTraffic } = require('../public/traffic-units');
const { createDashboard } = require('../server');
const NOW = Date.parse('2026-09-02T05:00:00Z');
const TOKEN = 'review-test-token-with-at-least-32-characters';
const config = () => ({ mikrotik: { ip: '192.0.2.1', snmp_community: 'test-community' }, interfaces: [{ id: 'wan1', label: 'WAN 1', color: '#123456', mk_name: 'ether1' }] });
const state = () => ({ version: 1, history: {}, hourly: {}, counters: {}, catalog: {}, lastModified: null, reports: { startDay: '2026-09-01', sent: {}, pending: {} } });
const sample = (rx, tx, uptime = 10000, index = 1) => ({ uptime, errors: [], counters: { wan1: { index, ...(rx === undefined ? {} : { rx: BigInt(rx) * 1024n }), ...(tx === undefined ? {} : { tx: BigInt(tx) * 1024n }) } } });
function tempDir(t) { const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mikrotik-test-')); t.after(() => fs.rmSync(dir, { recursive: true, force: true })); return dir; }

for (const tz of ['UTC', 'Asia/Ho_Chi_Minh', 'America/New_York']) {
  test(`day rollover is independent of host TZ (${tz}) and occurs once`, () => {
    const old = process.env.TZ; process.env.TZ = tz;
    try {
      const s = state(), c = config(); s.history['2026-08-31'] = { wan1: { dl: 100, ul: 50 } };
      applySample(s, c, sample(1000, 500), Date.parse('2026-08-31T16:59:30Z'));
      applySample(s, c, sample(1010, 510), Date.parse('2026-08-31T17:00:00Z'));
      applySample(s, c, sample(1020, 520), Date.parse('2026-08-31T17:00:30Z'));
      assert.deepEqual(s.history['2026-09-01'].wan1, { dl: 20, ul: 20 });
      assert.deepEqual(s.history['2026-08-31'].wan1, { dl: 100, ul: 50 });
    } finally { if (old === undefined) delete process.env.TZ; else process.env.TZ = old; }
  });
}
test('missed midnight window does not carry previous day totals; today is zero before first sample', () => {
  const s = state(), c = config(); s.history['2026-08-31'] = { wan1: { dl: 100, ul: 50 } };
  applySample(s, c, sample(1000, 500), Date.parse('2026-08-31T16:59:30Z'));
  assert.equal(getToday(s, c.interfaces, Date.parse('2026-08-31T17:00:05Z')).wan1.dl, 0);
  applySample(s, c, sample(1030, 520), Date.parse('2026-08-31T17:05:00Z'));
  assert.equal(s.history['2026-09-01'].wan1.dl, 30);
});
test('partial SNMP failure preserves each direction baseline', () => {
  const s = state(), c = config();
  applySample(s, c, sample(1000, 500), NOW);
  applySample(s, c, sample(1010, undefined), NOW + 30000);
  applySample(s, c, sample(1020, 520), NOW + 60000);
  assert.deepEqual(s.history[dayKey(NOW)].wan1, { dl: 20, ul: 20 });
});
test('keeps sub-KiB traffic and handles reboot / interface remapping', () => {
  const s = state(), c = config();
  applySample(s, c, sample(1, 1), NOW);
  const next = sample(1, 1); next.counters.wan1.rx += 512n;
  applySample(s, c, next, NOW + 30000);
  assert.equal(s.history[dayKey(NOW)].wan1.dl, 0.5);
  applySample(s, c, sample(20, 30, 100), NOW + 60000);
  assert.equal(s.history[dayKey(NOW)].wan1.dl, 20.5);
  applySample(s, c, sample(900, 900, 200, 2), NOW + 90000);
  assert.equal(s.history[dayKey(NOW)].wan1.dl, 20.5);
});
test('explicit counter discontinuity and uptime wrap are distinguished', () => {
  const s = state(), c = config();
  let a = sample(100, 100, 0xfffffff0); a.counters.wan1.discontinuity = 0;
  applySample(s, c, a, NOW);
  a = sample(110, 110, 100); a.counters.wan1.discontinuity = 0;
  applySample(s, c, a, NOW + 30000);
  assert.equal(s.history[dayKey(NOW)].wan1.dl, 10);
  a = sample(200, 200, 200); a.counters.wan1.discontinuity = 150;
  applySample(s, c, a, NOW + 60000);
  assert.equal(s.history[dayKey(NOW)].wan1.dl, 210);
});
test('hourly baselines never cross midnight and are independent per interface', () => {
  const s = state();
  s.hourly = { '2026-09-01T23': { wan1: { dl: 10, ul: 1 } }, '2026-09-02T00': { wan1: { dl: 20, ul: 5 } }, '2026-09-02T02': { wan1: { dl: 30, ul: 7 } } };
  const result = getHourly(s, config().interfaces, '2026-09-02', NOW);
  assert.deepEqual(result['00:00'].wan1, { dl: 20, ul: 5 });
  assert.deepEqual(result['01:00'].wan1, { dl: 0, ul: 0 });
  assert.deepEqual(result['02:00'].wan1, { dl: 10, ul: 2 });
});
test('day range uses Vietnam calendar boundaries and month range is bounded', () => {
  const s = state();
  for (const d of ['2025-09-01', '2025-10-01', '2026-08-26', '2026-08-27', '2026-09-02']) s.history[d] = { wan1: { dl: 1, ul: 1 } };
  assert.deepEqual(Object.keys(getHistory(s, config().interfaces, '7d', NOW)), ['2026-08-27', '2026-09-02']);
  assert.equal(getHistory(s, config().interfaces, '12m', NOW)['2025-09'], undefined);
  assert.throws(() => getHistory(s, config().interfaces, '0d', NOW));
});
test('configuration validation rejects missing arrays, duplicate IDs/names and unsafe keys/colors', () => {
  const c = config();
  for (const patch of [{}, { mikrotik: {} }, { mikrotik: { ip: '' }, interfaces: [] }, { mikrotik: { ip: 'example.com' }, interfaces: c.interfaces }]) assert.throws(() => mergeConfig(c, patch));
  for (const change of [{ id: '__proto__' }, { id: 'constructor' }, { color: 'red; background:url(x)' }, { label: '' }]) assert.throws(() => validateConfig({ ...c, interfaces: [{ ...c.interfaces[0], ...change }] }));
  assert.throws(() => validateConfig({ ...c, interfaces: [c.interfaces[0], { ...c.interfaces[0] }] }));
  assert.throws(() => validateConfig({ ...c, interfaces: [c.interfaces[0], { ...c.interfaces[0], id: 'wan2' }] }));
  assert.throws(() => mergeConfig(c, { mikrotik: { ip: '198.51.100.2' }, interfaces: c.interfaces }));
  const result = mergeConfig({ ...c, mikrotik: { ...c.mikrotik, user: 'old', pass: 'secret' } }, { mikrotik: { ip: '198.51.100.2', snmp_community: 'new' }, interfaces: c.interfaces });
  assert.equal(result.mikrotik.pass, undefined);
});
test('checkpoint imports legacy without changing originals and survives restart with counters', t => {
  const dir = tempDir(t), legacy = JSON.stringify({ '2026-09-02': { wan1: { dl: 50, ul: 10 } } });
  fs.writeFileSync(path.join(dir, 'history.json'), legacy);
  let store = new Store(dir, NOW);
  applySample(store.state, config(), sample(1000, 500), NOW);
  store.flush(NOW, true);
  store = new Store(dir, NOW + 60000);
  applySample(store.state, config(), sample(1020, 520), NOW + 60000);
  assert.deepEqual(store.state.history['2026-09-02'].wan1, { dl: 70, ul: 30 });
  assert.equal(fs.readFileSync(path.join(dir, 'history.json'), 'utf8'), legacy);
});
test('checkpoint throttles writes, recovers backup and refuses corrupt files', t => {
  const dir = tempDir(t), store = new Store(dir, NOW);
  store.flush(NOW, true);
  const initial = fs.readFileSync(store.file, 'utf8');
  store.state.history['2026-09-02'] = { wan1: { dl: 5, ul: 1 } };
  store.flush(NOW + 30000);
  assert.equal(fs.readFileSync(store.file, 'utf8'), initial);
  store.flush(NOW + 300000);
  fs.writeFileSync(store.file, 'broken');
  const recovered = new Store(dir, NOW);
  assert.ok(recovered.warning);
  assert.deepEqual(recovered.state, JSON.parse(initial));
  fs.writeFileSync(store.file + '.bak', 'broken');
  assert.throws(() => new Store(dir, NOW), /backup/);
  assert.equal(fs.readFileSync(store.file, 'utf8'), 'broken');
});
test('corrupt legacy history is not silently replaced', t => {
  const dir = tempDir(t); fs.writeFileSync(path.join(dir, 'history.json'), '{');
  assert.throws(() => new Store(dir, NOW));
  assert.equal(fs.existsSync(path.join(dir, 'state.json')), false);
});
function driverFixture(handler) {
  const driver = { Version2c: 1, calls: 0, walks: 0, closes: 0,
    isVarbindError: vb => !!vb.error, varbindError: vb => vb.error,
    createSession(host, community, options) {
      driver.calls++;
      const session = new EventEmitter();
      session.close = () => { driver.closes++; };
      session.subtree = (oid, feed, done) => { driver.walks++; feed([{ oid: oid + '.1', value: Buffer.from('ether1') }]); done(null); };
      session.get = (oids, done) => handler(oids, done, session);
      return session;
    }
  };
  return driver;
}
test('SNMP maps Counter64 buffers, reports partial errors, and rediscovers', async () => {
  let fail = true;
  const driver = driverFixture((oids, done) => done(null, oids.map(oid => ({ oid, ...(oid === OID.uptime ? { value: 1000 } : oid.startsWith(OID.name + '.') ? { value: Buffer.from('ether1') } : oid.startsWith(OID.tx + '.') && fail ? { error: 'NoSuchInstance' } : oid.startsWith(OID.discontinuity + '.') ? { error: 'NoSuchObject' } : { value: Buffer.from('0000000000100000', 'hex') }) }))));
  const client = new SnmpClient(driver);
  const result = await client.poll(config(), NOW);
  assert.equal(result.counters.wan1.rx, 1048576n);
  assert.equal(result.counters.wan1.tx, undefined);
  assert.equal(result.errors.length, 1);
  fail = false; await client.poll(config(), NOW + 30000);
  assert.equal(driver.walks, 2);
  assert.equal(driver.calls, driver.closes);
});
test('SNMP refuses counters whose cached index now names a different interface', async () => {
  const driver = driverFixture((oids, done) => done(null, oids.map(oid => ({ oid, value: oid === OID.uptime ? 1000 : oid.startsWith(OID.name + '.') ? 'ether9' : 999999 }))));
  const result = await new SnmpClient(driver).poll(config(), NOW);
  assert.equal(result.counters.wan1, undefined);
  assert.ok(result.errors.length);
});
test('SNMP socket errors reject once and close session', async () => {
  const driver = driverFixture((oids, done, session) => { session.emit('error', new Error('timeout')); done(new Error('second error')); });
  await assert.rejects(new SnmpClient(driver).poll(config(), NOW), /timeout/);
  assert.equal(driver.calls, driver.closes);
});
test('reports include configured and archived interfaces, and split long messages', () => {
  const s = state(); s.history['2026-09-01'] = { wan1: { dl: 1, ul: 2 }, wan3: { dl: 1048576, ul: 0 }, old: { dl: 1, ul: 1 } };
  const text = buildReport(s, 'day:2026-09-01', [...config().interfaces, { id: 'wan3', label: 'VNPT' }]).join('');
  assert.match(text, /Báo cáo lưu lượng ngày 01\/09\/2026/);
  assert.match(text, /VNPT: ⬇ 1.00 GB/); assert.match(text, /old:/); assert.doesNotMatch(text, /FPT|Viettel|RB5009/);
  assert.match(buildReport(s, 'month:2026-09', config().interfaces).join(''), /Báo cáo lưu lượng tháng 09\/2026/);
  for (let i = 0; i < 200; i++) s.history['2026-09-01']['wan' + i] = { dl: 1, ul: 1 };
  const chunks = buildReport(s, 'day:2026-09-01', config().interfaces);
  assert.ok(chunks.length > 1); assert.ok(chunks.every(c => c.length <= 3500));
});
test('dashboard and Telegram switch to TB at 1024 GB, including combined totals', () => {
  const threshold = 1024 * KB_PER_GB;
  assert.equal(formatTraffic(1023.99 * KB_PER_GB), '1023.99 GB');
  assert.equal(formatTraffic(threshold), '1.00 TB');
  assert.equal(formatLargeTraffic(threshold, null), '1.00 TB');
  assert.equal(formatLargeTraffic(threshold * 1.5, 3), '1.50 TB');
  assert.equal(formatTraffic(512 * 1024), '512.0 MB');

  const s = state();
  s.history['2026-09-01'] = {
    wan1: { dl: threshold, ul: 512 * KB_PER_GB },
    wan2: { dl: 512 * KB_PER_GB, ul: 512 * KB_PER_GB }
  };
  for (const period of ['day:2026-09-01', 'month:2026-09', 'year:2026']) {
    const report = buildReport(s, period, config().interfaces).join('');
    assert.match(report, /WAN 1: ⬇ 1\.00 TB  ⬆ 512\.00 GB/);
    assert.match(report, /📦 Tổng: ⬇ 1\.50 TB  ⬆ 1\.00 TB\n💾 Tổng cộng: 2\.50 TB/);
  }
});
test('Telegram failure is retried after backoff, and acknowledged reports survive restart', async t => {
  const dir = tempDir(t), store = new Store(dir, NOW), c = { ...config(), telegram: { bot_token: 'fake', chat_id: 'fake' } };
  store.state.history['2026-09-01'] = { wan1: { dl: 100, ul: 20 } };
  let calls = 0;
  let reporter = new Reporter(store, () => c, async () => { calls++; if (calls === 1) throw Object.assign(new Error('429'), { retryAfter: 60 }); });
  assert.ok((await reporter.run(NOW)).error);
  assert.equal(store.state.reports.sent['day:2026-09-01'], undefined);
  await reporter.run(NOW + 30000); assert.equal(calls, 1);
  await reporter.run(NOW + 60000); assert.equal(calls, 2);
  reporter = new Reporter(new Store(dir, NOW + 90000), () => c, async () => { calls++; });
  await reporter.run(NOW + 90000); assert.equal(calls, 2);
});
test('month reports catch up after restart, without relying on SNMP or midnight polling', async t => {
  const dir = tempDir(t), time = Date.parse('2026-08-31T17:02:00Z'), store = new Store(dir, time);
  store.state.history['2026-08-31'] = { wan1: { dl: 100, ul: 20 } };
  const messages = [], reporter = new Reporter(store, () => ({ ...config(), telegram: { bot_token: 'fake', chat_id: 'fake' } }), async (c, m) => messages.push(m));
  await reporter.run(time); await reporter.run(time + 30000);
  assert.equal(messages.length, 2); assert.match(messages[1], /tháng 08\/2026/);
});
test('yearly Telegram reports become due at 00:02 Vietnam time and sum only the previous calendar year', async t => {
  const due = Date.parse('2026-12-31T17:02:00Z');
  const dir = tempDir(t), store = new Store(dir, due - 60000);
  const GB = 1048576;
  store.state.history = {
    '2025-12-31': { wan1: { dl: 100 * GB, ul: 0 } },
    '2026-01-01': { wan1: { dl: GB, ul: 2 * GB } },
    '2026-12-31': { wan1: { dl: 3 * GB, ul: GB }, archived: { dl: 2 * GB, ul: 0 } },
    '2027-01-01': { wan1: { dl: 100 * GB, ul: 0 } }
  };
  store.state.catalog.archived = { label: 'WAN cũ', color: '#123456' };
  const c = { ...config(), telegram: { bot_token: 'fake', chat_id: 'fake', daily: false, monthly: false, yearly: true } };
  const messages = [];
  const send = async (_, message) => messages.push(message);
  const reporter = new Reporter(store, () => c, send);
  assert.equal((await reporter.run(due - 1)).sent, 0);
  assert.equal((await reporter.run(due)).sent, 1);
  assert.deepEqual(messages, [
    '📊 Báo cáo lưu lượng năm 2026\n' +
    '🌐 WAN 1: ⬇ 4.00 GB  ⬆ 3.00 GB\n' +
    '🌐 WAN cũ: ⬇ 2.00 GB  ⬆ 0.00 GB\n' +
    '📦 Tổng: ⬇ 6.00 GB  ⬆ 3.00 GB\n' +
    '💾 Tổng cộng: 9.00 GB\n'
  ]);
  const restarted = new Store(dir, due + 30000);
  assert.equal(restarted.state.reports.sent['year:2026'], due);
  assert.equal((await new Reporter(restarted, () => c, send).run(due + 30000)).sent, 0);
});
test('yearly Telegram reports catch up after downtime and pause retries while switched off', async t => {
  const time = Date.parse('2027-01-02T08:00:00+07:00');
  const dir = tempDir(t), store = new Store(dir, time - 3 * 86400000);
  store.state.history['2026-12-31'] = { wan1: { dl: 1048576, ul: 0 } };
  const c = { ...config(), telegram: { bot_token: 'fake', chat_id: 'fake', daily: false, monthly: false } };
  let attempts = 0;
  const send = async () => { if (++attempts === 1) throw new Error('Connection failed'); };
  const reporter = new Reporter(store, () => c, send);
  assert.equal((await reporter.run(time)).sent, 0);
  assert.equal(attempts, 0);
  c.telegram.yearly = true;
  assert.equal((await reporter.run(time)).error, 'Connection failed');
  const restarted = new Store(dir, time + 30000);
  assert.equal(restarted.state.reports.pending['year:2026'].attempts, 1);
  const retry = new Reporter(restarted, () => c, send);
  c.telegram.yearly = false;
  assert.equal((await retry.run(time + 30000)).sent, 0);
  assert.equal(attempts, 1);
  c.telegram.yearly = true;
  assert.equal((await retry.run(time + 30000)).sent, 1);
  assert.equal(attempts, 2);
});
test('HTTP 200 with Telegram ok:false is failure; transport errors settle once', async () => {
  const transport = { request(options, callback) {
    const req = new EventEmitter(); req.destroy = () => req.emit('error', new Error('socket hang up'));
    req.end = () => { const res = new EventEmitter(); res.statusCode = 200; callback(res); res.emit('data', '{"ok":false}'); res.emit('end'); req.emit('error', new Error('late error')); };
    return req;
  } };
  await assert.rejects(sendTelegram({ bot_token: 'fake', chat_id: 'fake' }, 'test', transport), /Telegram từ chối/);
});
async function apiFixture(t, extra = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mikrotik-api-test-')); fs.writeFileSync(path.join(dir, 'config.json'), JSON.stringify(config()));
  let polls = 0;
  const client = { invalidate() {}, async poll() { polls++; return sample(1000 + polls * 10, 500); } };
  const dashboard = createDashboard({ dataDir: dir, adminToken: TOKEN, now: () => NOW, client, testClient: client, ...extra });
  const server = await new Promise(resolve => { const s = dashboard.app.listen(0, '127.0.0.1', () => resolve(s)); });
  t.after(async () => {
    try { await dashboard.stop(); }
    finally { server.closeAllConnections(); await new Promise(resolve => server.close(resolve)); fs.rmSync(dir, { recursive: true, force: true }); }
  });
  const base = `http://127.0.0.1:${server.address().port}`;
  const request = (url, body, token = TOKEN) => fetch(base + url, body === undefined ? {} : { method: 'POST', headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) }, body: JSON.stringify(body) });
  return { dashboard, request, base, dir, polls: () => polls };
}
test('API requires auth for every mutation and invalid config never changes memory/disk', async t => {
  const { request, dir, dashboard } = await apiFixture(t);
  const original = fs.readFileSync(path.join(dir, 'config.json'), 'utf8');
  for (const route of ['/api/config', '/api/test-connection', '/api/trigger-telegram']) assert.equal((await request(route, {}, '')).status, 401);
  assert.equal((await request('/api/config', {})).status, 400);
  assert.equal(fs.readFileSync(path.join(dir, 'config.json'), 'utf8'), original);
  await dashboard.cycle();
  assert.equal((await (await request('/api/status')).json()).online, true);
  const data = await (await request('/api/config')).json();
  assert.equal(data.mikrotik.snmp_community, undefined);
});
test('test-connection rejects a different destination before any network access', async t => {
  const { request, polls } = await apiFixture(t);
  assert.equal((await request('/api/test-connection', { ip: '198.51.100.1' })).status, 400);
  assert.equal(polls(), 0);
  assert.equal((await (await request('/api/test-connection', {})).json()).success, true);
});
test('test-connection reports actual SNMP failure and survives subsequent requests', async t => {
  const { request } = await apiFixture(t, { testClient: { async poll() { throw new Error('timeout'); } } });
  for (let i = 0; i < 2; i++) assert.equal((await (await request('/api/test-connection', {})).json()).success, false);
  assert.equal((await request('/api/config')).status, 200);
});
test('API validates query shapes, bounds payloads and serves local script with CSP', async t => {
  const { request, base } = await apiFixture(t);
  for (const url of ['/api/history?range=7d&range=3d', '/api/hourly?day=2026-02-31', '/api/history?range=99999d']) assert.equal((await request(url)).status, 400);
  const r = await request('/api/config', { oversized: 'a'.repeat(20000) }); assert.equal(r.status, 413);
  const response = await fetch(base + '/'); assert.match(response.headers.get('content-security-policy'), /script-src 'self';/);
  assert.equal((await fetch(base + '/vendor/chart.js')).status, 200);
});
test('concurrent collector ticks share a poll and ignore an old response after config save', async t => {
  let finish, calls = 0;
  const client = { invalidate() {}, poll() { calls++; return new Promise(resolve => { finish = resolve; }); } };
  const { dashboard, request } = await apiFixture(t, { client });
  const a = dashboard.cycle(), b = dashboard.cycle(); assert.equal(calls, 1);
  const c = config(); c.interfaces[0].mk_name = 'ether2';
  assert.equal((await request('/api/config', c)).status, 200);
  finish(sample(1000, 500)); await Promise.all([a, b]);
  assert.deepEqual(dashboard.store.state.history, {});
});
test('admin rate limiting bounds repeated mutations', async t => {
  const { request } = await apiFixture(t);
  for (let i = 0; i < 20; i++) await request('/api/config', {}, 'wrong');
  assert.equal((await request('/api/config', {}, 'wrong')).status, 429);
});
