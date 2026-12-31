const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const ExcelJS = require('exceljs');
const { makeReport, exportWorkbook, reportOptions } = require('../lib/export');
const { mergeConfig } = require('../lib/config');
const { Reporter } = require('../lib/reports');
const { Store } = require('../lib/store');
const { createDashboard } = require('../server');
const NOW = Date.parse('2026-09-02T05:30:00Z'), GB = 1048576;
const TOKEN = 'feature-test-admin-token-at-least-32-characters';
const BOT = '123456789:fakeTokenForTestsOnlyabcdefghijklmnop';
const config = () => ({ mikrotik: { ip: '192.0.2.1', snmp_community: 'fixture' }, interfaces: [{ id: 'wan1', mk_name: 'ether1', label: 'WAN 1', color: '#123456' }], telegram: { bot_token: BOT, chat_id: '-1001234567890' } });
function fixtureState() {
  return { version: 1, counters: {}, catalog: { old: { label: '=HYPERLINK("https://example.com")', color: '#654321' } },
    history: { '2026-08-01': { wan1: { dl: GB, ul: GB } }, '2026-08-02': { wan1: { dl: GB, ul: 0 } }, '2026-08-31': { wan1: { dl: 99 * GB, ul: 0 } }, '2026-09-01': { wan1: { dl: 2 * GB, ul: GB }, old: { dl: GB, ul: 0 } }, '2026-09-02': { wan1: { dl: GB, ul: 0 } } },
    hourly: { '2026-09-01T23': { wan1: { dl: 2 * GB, ul: GB } }, '2026-09-02T00': { wan1: { dl: GB / 2, ul: 0 } }, '2026-09-02T02': { wan1: { dl: GB, ul: 0 } } },
    lastModified: NOW, reports: { startDay: '2026-09-01', sent: {}, pending: {} } };
}
test('reports include archived interfaces, preserve unknown cells, and exclude future hours', () => {
  const s = fixtureState(), c = config();
  assert.equal(reportOptions(s, c, NOW).interfaces.find(i => i.id === 'old').archived, true);
  const r = makeReport(s, c, { type: 'hourly', from: '2026-09-02', to: '2026-09-02', ids: 'wan1,old' }, NOW);
  assert.equal(r.rows.length, 13); assert.equal(r.rows[1].values.wan1, null);
  assert.equal(r.rows[2].values.wan1.dl, GB / 2); assert.equal(r.totals[0].dl, GB); assert.equal(r.totals[1].samples, 0);
  assert.equal(r.incomplete, true);
});
test('monthly comparison aligns elapsed calendar days and clamps February safely', () => {
  const r = makeReport(fixtureState(), config(), { type: 'monthly', from: '2026-09', to: '2026-09', ids: 'wan1', compareFrom: '2026-08', compareTo: '2026-08', align: 'true' }, NOW);
  assert.equal(r.comparison.range.end, '2026-08-02'); assert.equal(r.comparison.totals[0].dl, 2 * GB);
  const march = Date.parse('2026-03-31T10:00:00Z');
  const feb = makeReport(fixtureState(), config(), { type: 'monthly', from: '2026-03', to: '2026-03', ids: 'wan1', compareFrom: '2026-02', compareTo: '2026-02' }, march);
  assert.equal(feb.comparison.range.end, '2026-02-28');
  const year = makeReport(fixtureState(), config(), { type: 'yearly', from: '2024', to: '2024', ids: 'wan1', compareFrom: '2023', compareTo: '2023' }, Date.parse('2024-02-29T10:00:00Z'));
  assert.equal(year.comparison.range.end, '2023-02-28');
});
test('report validation bounds work and rejects duplicate/unknown IDs and query arrays', () => {
  const q = { type: 'daily', from: '2026-09-01', to: '2026-09-02', ids: 'wan1' };
  for (const patch of [{ type: 'bad' }, { from: ['2026-09-01'] }, { ids: 'wan1,wan1' }, { ids: '__proto__' }, { ids: '' }, { from: '2026-02-30' }, { to: '2026-09-03' }, { from: '2000-01-01' }, { compareFrom: '2026-08-01' }, { align: 'yes' }, { surprise: 'value' }]) assert.throws(() => makeReport(fixtureState(), config(), { ...q, ...patch }, NOW));
});
for (const [type, from, to] of [['hourly', '2026-09-02', '2026-09-02'], ['daily', '2026-09-01', '2026-09-02'], ['monthly', '2026-08', '2026-09'], ['yearly', '2025', '2026']]) {
  test(`xlsx ${type}: dates, numeric cells, cached totals, filters and safe text survive reopening`, async () => {
    const report = makeReport(fixtureState(), config(), { type, from, to, ids: 'wan1,old' }, NOW);
    const { buffer, filename } = await exportWorkbook(report);
    assert.match(filename, /\.xlsx$/); assert.equal(buffer.subarray(0, 2).toString(), 'PK');
    const book = new ExcelJS.Workbook(); await book.xlsx.load(buffer);
    assert.deepEqual(book.worksheets.map(s => s.name), ['Tổng quan', 'Chi tiết']);
    const sheet = book.getWorksheet('Chi tiết');
    assert.ok(sheet.getCell('A3').value instanceof Date); assert.equal(sheet.views[0].ySplit, 2); assert.ok(sheet.autoFilter);
    const total = sheet.getRow(sheet.rowCount);
    assert.equal(total.getCell(2).result, report.totals[0].dl / GB);
    const archiveLabel = book.getWorksheet('Tổng quan').getCell('A12');
    assert.equal(archiveLabel.type, ExcelJS.ValueType.String); assert.match(archiveLabel.value, /^=HYPERLINK/);
    assert.equal(book.getWorksheet('Tổng quan').getCell('B4').value.toISOString(), '2026-09-02T12:30:00.000Z');
  });
}
test('comparison workbook handles zero reference and entirely missing WAN data', async () => {
  const s = fixtureState(); s.history['2026-08-02'].wan1 = { dl: 0, ul: 0 };
  const r = makeReport(s, config(), { type: 'daily', from: '2026-09-02', to: '2026-09-02', ids: 'wan1,old', compareFrom: '2026-08-02', compareTo: '2026-08-02' }, NOW);
  const book = new ExcelJS.Workbook(); await book.xlsx.load((await exportWorkbook(r)).buffer);
  const sheet = book.getWorksheet('So sánh');
  assert.equal(sheet.getCell('E6').value, 'Không tính được %'); assert.equal(sheet.getCell('E7').value, null);
});
async function api(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dashboard-features-')); fs.writeFileSync(path.join(dir, 'config.json'), JSON.stringify(config()));
  let messages = 0, lists = 0, counter = 1000n;
  const client = { invalidate() {}, async poll(c) { counter += 100n; return { uptime: 10000, errors: [], counters: Object.fromEntries(c.interfaces.map(i => [i.id, { index: 1, rx: counter * 1024n, tx: counter * 1024n }])) }; } };
  const dashboard = createDashboard({ dataDir: dir, adminToken: TOKEN, now: () => NOW, client, testClient: client,
    discoveryClient: { async listInterfaces() { lists++; return [{ name: 'ether1', index: 1 }, { name: 'pppoe-out1', index: 5 }]; } },
    sendTelegram: async () => { messages++; }
  });
  dashboard.store.state = fixtureState(); dashboard.store.state.reports.sent = { 'day:2026-09-01': NOW };
  const server = await new Promise(resolve => { const s = dashboard.app.listen(0, '127.0.0.1', () => resolve(s)); });
  const base = `http://127.0.0.1:${server.address().port}`;
  t.after(async () => { await dashboard.stop(); server.closeAllConnections(); await new Promise(resolve => server.close(resolve)); fs.rmSync(dir, { recursive: true, force: true }); });
  const request = (url, body, token = TOKEN) => fetch(base + url, body === undefined ? {} : { method: 'POST', headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: 'Bearer ' + token } : {}) }, body: JSON.stringify(body) });
  return { request, dashboard, dir, messages: () => messages, lists: () => lists };
}
test('settings, discovery and test message are protected; secrets never leave settings API', async t => {
  const { request, messages, lists } = await api(t);
  for (const route of ['/api/admin/settings', '/api/interfaces', '/api/telegram/test']) assert.equal((await request(route, {}, '')).status, 401);
  assert.equal(messages(), 0); assert.equal(lists(), 0);
  const settings = await (await request('/api/admin/settings', {})).json();
  assert.equal(settings.telegram.yearly, false);
  assert.equal(settings.telegram.tokenConfigured, true); assert.equal(settings.telegram.bot_token, undefined); assert.equal(settings.mikrotik.snmp_community, undefined);
  assert.equal((await request('/api/interfaces', { ip: '198.51.100.1' })).status, 400); assert.equal(lists(), 0);
  assert.equal((await (await request('/api/interfaces', {})).json()).interfaces.length, 2);
  assert.equal((await request('/api/telegram/test', { bot_token: '', chat_id: '-1001234567890' })).status, 200); assert.equal(messages(), 1);
});
test('Telegram changes apply immediately, blank token preserves secret, invalid save is atomic', async t => {
  const { request, dir } = await api(t);
  const c = config(); const body = { ...c, telegram: { enabled: false, daily: false, monthly: true, yearly: true, bot_token: '', chat_id: '-1001234567890' } };
  assert.equal((await request('/api/config', body)).status, 200);
  const saved = fs.readFileSync(path.join(dir, 'config.json'), 'utf8');
  assert.equal(JSON.parse(saved).telegram.bot_token, BOT);
  assert.equal(JSON.parse(saved).telegram.yearly, true);
  const settings = await (await request('/api/admin/settings', {})).json();
  assert.equal(settings.telegram.daily, false);
  assert.equal(settings.telegram.yearly, true);
  assert.equal((await request('/api/config', { ...body, telegram: { ...body.telegram, yearly: 'false' } })).status, 400);
  body.telegram.bot_token = 'invalid'; assert.equal((await request('/api/config', body)).status, 400);
  assert.equal(fs.readFileSync(path.join(dir, 'config.json'), 'utf8'), saved);
  assert.equal((await request('/api/trigger-telegram', {})).status, 400);
});
test('disable and resume retain history, reset baseline, and exclude the inactive WAN from polling', async t => {
  const { request, dashboard } = await api(t);
  await dashboard.cycle(); const initial = dashboard.store.state.history['2026-09-02'].wan1.dl;
  const c = config(); c.interfaces[0].enabled = false;
  assert.equal((await request('/api/config', c)).status, 200); await dashboard.cycle();
  assert.equal(dashboard.store.state.history['2026-09-02'].wan1.dl, initial);
  assert.equal((await (await request('/api/config')).json()).interfaces.length, 0);
  assert.equal((await (await request('/api/report-options')).json()).interfaces.find(i => i.id === 'wan1').archived, true);
  c.interfaces[0].enabled = true; assert.equal((await request('/api/config', c)).status, 200); await dashboard.cycle();
  assert.equal(dashboard.store.state.history['2026-09-02'].wan1.dl, initial);
  await dashboard.cycle(); assert.equal(dashboard.store.state.history['2026-09-02'].wan1.dl, initial + 100);
});
test('export API delivers real xlsx and rejects bad requests without changing history', async t => {
  const { request, dashboard } = await api(t), before = JSON.stringify(dashboard.store.state);
  const r = await request('/api/export.xlsx?type=daily&from=2026-09-01&to=2026-09-02&ids=wan1,old');
  assert.equal(r.status, 200); assert.match(r.headers.get('content-type'), /spreadsheetml/);
  assert.match(r.headers.get('content-disposition'), /Traffic_Ngay_2026-09-01_2026-09-02.xlsx/);
  const book = new ExcelJS.Workbook(); await book.xlsx.load(await r.arrayBuffer()); assert.equal(book.worksheets.length, 2);
  assert.equal((await request('/api/export.xlsx?type=daily&from=2026-09-01&from=x&to=2026-09-02')).status, 400);
  assert.equal(JSON.stringify(dashboard.store.state), before);
});
test('Telegram daily/monthly switches also pause pending messages without marking them sent', async t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'report-switch-')); t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const store = new Store(dir, NOW); store.state = fixtureState(); store.state.reports.pending['day:2026-09-01'] = { chunks: ['test'], index: 0, attempts: 0, nextAttempt: 0 };
  const c = config(); c.telegram.daily = false; c.telegram.monthly = false; let sent = 0;
  const reporter = new Reporter(store, () => c, async () => { sent++; });
  await reporter.run(NOW); assert.equal(sent, 0); assert.equal(store.state.reports.sent['day:2026-09-01'], undefined);
  c.telegram.daily = true; await reporter.run(NOW); assert.equal(sent, 1); assert.equal(store.state.reports.sent['day:2026-09-01'], NOW);
});
test('legacy Telegram configuration keeps its default schedule on ordinary edits', () => {
  const c = config(), next = mergeConfig(c, { mikrotik: { ip: '' }, interfaces: c.interfaces });
  assert.deepEqual(next.telegram, c.telegram);
});
