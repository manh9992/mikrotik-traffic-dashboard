const express = require('express');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { Store, atomicWrite } = require('./lib/store');
const { validateConfig, mergeConfig, mergeTelegram, activeInterfaces } = require('./lib/config');
const { SnmpClient } = require('./lib/snmp');
const { Reporter, sendTelegram } = require('./lib/reports');
const { reportOptions, makeReport, exportWorkbook } = require('./lib/export');
const { dayKey, hourKey, validDay, applySample, getToday, getHourly, getHistory } = require('./lib/traffic');

function loadAdminToken(dir, envToken) {
  if (envToken !== undefined) {
    if (!/^[\x21-\x7e]{32,256}$/.test(envToken)) throw new Error('DASHBOARD_ADMIN_TOKEN phải có 32–256 ký tự ASCII, không có khoảng trắng.');
    return envToken;
  }
  const file = path.join(dir, '.admin-token');
  if (!fs.existsSync(file)) fs.writeFileSync(file, crypto.randomBytes(32).toString('hex'), { mode: 0o600, flag: 'wx' });
  fs.chmodSync(file, 0o600);
  const token = fs.readFileSync(file, 'utf8').trim();
  if (!/^[\x21-\x7e]{32,256}$/.test(token)) throw new Error('.admin-token không hợp lệ.');
  return token;
}

function createDashboard(options = {}) {
  const dir = options.dataDir || process.env.DATA_DIR || __dirname;
  const now = options.now || Date.now;
  const configFile = path.join(dir, 'config.json');
  let config = validateConfig(JSON.parse(fs.readFileSync(configFile, 'utf8')));
  const token = loadAdminToken(dir, options.adminToken ?? process.env.DASHBOARD_ADMIN_TOKEN);
  const expected = crypto.createHash('sha256').update(token).digest();
  const store = options.store || new Store(dir, now());
  const client = options.client || new SnmpClient();
  const testClient = options.testClient || new SnmpClient();
  const discoveryClient = options.discoveryClient || new SnmpClient();
  const reporter = new Reporter(store, () => config, options.sendTelegram);
  const app = express();
  let revision = 0, stopping = false, timer, running = null, testing = false, discovering = false, telegramTesting = false, exporting = 0;
  let status = { online: false, error: 'Chưa có mẫu SNMP hợp lệ.', lastSuccess: null };
  let storageError = null;
  app.disable('x-powered-by');
  app.set('query parser', 'simple');
  app.use((req, res, next) => {
    res.set({ 'X-Content-Type-Options': 'nosniff', 'X-Frame-Options': 'DENY', 'Referrer-Policy': 'no-referrer',
      'Content-Security-Policy': "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'self'; font-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'" });
    if (req.path.startsWith('/api/')) res.set('Cache-Control', 'no-store');
    next();
  });
  const buckets = new Map();
  function admin(req, res, next) {
    const time = now(), key = req.ip;
    for (const [ip, bucket] of buckets) if (bucket.until <= time) buckets.delete(ip);
    if (!buckets.has(key)) {
      if (buckets.size >= 4096) return res.status(429).json({ error: 'Quá nhiều yêu cầu.' });
      buckets.set(key, { count: 0, until: time + 60000 });
    }
    const bucket = buckets.get(key);
    if (++bucket.count > 20) return res.status(429).set('Retry-After', '60').json({ error: 'Vui lòng thử lại sau một phút.' });
    const auth = req.get('Authorization') || '';
    const candidate = auth.startsWith('Bearer ') ? auth.slice(7) : '';
    const actual = crypto.createHash('sha256').update(candidate.slice(0, 257)).digest();
    if (!crypto.timingSafeEqual(expected, actual)) return res.status(401).json({ error: 'Mã quản trị không đúng hoặc chưa được nhập.' });
    if (req.get('Sec-Fetch-Site') === 'cross-site') return res.status(403).json({ error: 'Yêu cầu khác nguồn bị từ chối.' });
    next();
  }
  app.use('/api', (req, res, next) => {
    if (req.method === 'GET' || req.method === 'HEAD') return next();
    return admin(req, res, next);
  });
  app.use('/api', express.json({ limit: '16kb', strict: true }));
  app.get('/api/config', (req, res) => res.json({ mikrotik: { ip: '' }, interfaces: activeInterfaces(config), timezone: 'Asia/Ho_Chi_Minh' }));
  app.post('/api/admin/settings', (req, res) => res.json({ mikrotik: { ip: config.mikrotik.ip }, interfaces: config.interfaces, telegram: {
    enabled: config.telegram?.enabled ?? !!(config.telegram?.bot_token && config.telegram?.chat_id),
    daily: config.telegram?.daily !== false, monthly: config.telegram?.monthly !== false, yearly: config.telegram?.yearly === true,
    tokenConfigured: !!config.telegram?.bot_token, chat_id: config.telegram?.chat_id || ''
  } }));
  app.post('/api/config', (req, res) => {
    let next;
    try { next = mergeConfig(config, req.body); }
    catch (error) { return res.status(400).json({ error: error.message }); }
    if (reporter.busy && JSON.stringify(next.telegram) !== JSON.stringify(config.telegram)) return res.status(409).json({ error: 'Đang gửi báo cáo Telegram. Vui lòng lưu lại sau vài giây.' });
    try { atomicWrite(configFile, JSON.stringify(next, null, 2) + '\n'); }
    catch (_) { return res.status(500).json({ error: 'Không lưu được cấu hình; cấu hình đang chạy được giữ nguyên.' }); }
    for (const iface of next.interfaces) {
      const old = config.interfaces.find(i => i.id === iface.id);
      if (!old || (old.enabled === false) !== (iface.enabled === false) || old.mk_name !== iface.mk_name || next.mikrotik.ip !== config.mikrotik.ip) delete store.state.counters[iface.id];
      store.state.catalog[iface.id] = { label: iface.label, color: iface.color };
    }
    for (const old of config.interfaces) if (!next.interfaces.some(i => i.id === old.id)) delete store.state.counters[old.id];
    config = next; revision++; client.invalidate(); flush(true);
    status = { ...status, online: false, error: 'Đang kiểm tra cấu hình mới.' };
    res.json({ success: true });
  });
  app.get('/api/today', (req, res) => res.json(getToday(store.state, activeInterfaces(config), now())));
  app.get('/api/report-options', (req, res) => res.json(reportOptions(store.state, config, now())));
  app.get('/api/report', (req, res) => {
    try { res.json(makeReport(store.state, config, req.query, now())); }
    catch (error) { res.status(400).json({ error: error.message }); }
  });
  const exportBuckets = new Map();
  app.get('/api/export.xlsx', async (req, res) => {
    const time = now();
    for (const [ip, b] of exportBuckets) if (b.until <= time) exportBuckets.delete(ip);
    const bucket = exportBuckets.get(req.ip) || { count: 0, until: time + 60000 };
    if (exporting >= 2 || bucket.count >= 10 || exportBuckets.size >= 4096) return res.status(429).set('Retry-After', '60').json({ error: 'Đang tạo nhiều báo cáo. Vui lòng thử lại sau một phút.' });
    let report;
    try { report = makeReport(store.state, config, req.query, time); }
    catch (error) { return res.status(400).json({ error: error.message }); }
    bucket.count++; exportBuckets.set(req.ip, bucket); exporting++;
    try {
      const { filename, buffer } = await exportWorkbook(report);
      res.set({ 'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', 'Content-Disposition': `attachment; filename="${filename}"` }).send(Buffer.from(buffer));
    } catch (_) { res.status(500).json({ error: 'Không tạo được file Excel. Vui lòng thử lại.' }); }
    finally { exporting--; }
  });
  app.post('/api/interfaces', async (req, res) => {
    if (req.body?.ip && req.body.ip !== config.mikrotik.ip) return res.status(400).json({ error: 'Lưu IP và community mới trước khi tải danh sách interface.' });
    if (discovering) return res.status(429).json({ error: 'Đang tải danh sách interface.' });
    discovering = true;
    const version = revision, snapshot = config;
    try {
      const interfaces = await discoveryClient.listInterfaces(snapshot, now());
      if (version !== revision) return res.status(409).json({ error: 'Cấu hình đã thay đổi. Vui lòng tải lại danh sách.' });
      res.json({ interfaces });
    } catch (_) { res.status(502).json({ error: 'Không đọc được danh sách interface. Kiểm tra SNMP của router đã lưu.' }); }
    finally { discovering = false; }
  });
  app.post('/api/telegram/test', async (req, res) => {
    if (telegramTesting) return res.status(429).json({ error: 'Đang gửi tin thử.' });
    let telegram;
    try {
      telegram = mergeTelegram(config.telegram, req.body);
      if (!telegram.bot_token || !telegram.chat_id) throw new Error('Nhập Bot token và Chat ID trước khi gửi tin thử.');
    } catch (error) { return res.status(400).json({ error: error.message }); }
    telegramTesting = true;
    try {
      await (options.sendTelegram || sendTelegram)(telegram, '✅ MikroTik Traffic Dashboard: kết nối Telegram thành công. Đây là tin thử, không phải báo cáo lưu lượng.');
      res.json({ success: true, message: 'Telegram đã xác nhận gửi tin thử.' });
    } catch (_) { res.status(502).json({ error: 'Không gửi được tin thử. Kiểm tra Bot token, Chat ID và quyền gửi tin của bot.' }); }
    finally { telegramTesting = false; }
  });
  app.get('/api/status', (req, res) => {
    const stale = !status.lastSuccess || now() - status.lastSuccess > 120000;
    res.json({ ...status, online: status.online && !stale && !storageError,
      error: storageError || status.error || (stale ? 'Dữ liệu SNMP đã quá hạn.' : null),
      storageWarning: store.warning, telegramError: reporter.error });
  });
  app.get('/api/history', (req, res) => {
    try {
      const range = req.query.range || '7d';
      if (typeof range !== 'string') throw new Error('Khoảng thời gian không hợp lệ.');
      res.json(getHistory(store.state, activeInterfaces(config), range, now()));
    } catch (error) { res.status(400).json({ error: error.message }); }
  });
  app.get('/api/hourly', (req, res) => {
    const day = req.query.day || dayKey(now());
    if (!validDay(day) || day > dayKey(now())) return res.status(400).json({ error: 'Ngày không hợp lệ hoặc ở tương lai.' });
    res.json(getHourly(store.state, activeInterfaces(config), day, now()));
  });
  app.post('/api/test-connection', async (req, res) => {
    if (!req.body || typeof req.body !== 'object' || Array.isArray(req.body)) return res.status(400).json({ error: 'Yêu cầu không hợp lệ.' });
    if (req.body.ip && req.body.ip !== config.mikrotik.ip) return res.status(400).json({ error: 'Hãy lưu IP và SNMP community mới trước khi kiểm tra.' });
    if (testing) return res.status(429).json({ error: 'Đang kiểm tra kết nối.' });
    testing = true;
    try {
      const result = await testClient.poll({ ...config, interfaces: activeInterfaces(config) }, now());
      res.json(result.errors.length ? { success: false, error: result.errors.join('; ') } : { success: true, message: 'SNMP hoạt động, đã đọc được các đường truyền cấu hình.' });
    } catch (_) { res.json({ success: false, error: 'Không đọc được SNMP. Kiểm tra IP, community và firewall UDP 161.' }); }
    finally { testing = false; }
  });
  app.post('/api/trigger-telegram', async (req, res) => {
    try {
      const result = await reporter.run(now());
      if (result.disabled) return res.status(400).json({ error: 'Chưa cấu hình Telegram.' });
      if (result.error) return res.status(502).json({ success: false, ...result });
      res.json({ success: true, ...result, message: result.sent ? 'Telegram đã xác nhận gửi.' : 'Không có báo cáo mới hoặc đang chờ lần thử tiếp theo.' });
    } catch (_) { res.status(500).json({ error: 'Không lưu được trạng thái báo cáo.' }); }
  });
  app.get('/vendor/chart.js', (req, res) => res.sendFile(path.join(path.dirname(require.resolve('chart.js')), 'chart.umd.js')));
  app.use(express.static(path.join(__dirname, 'public')));
  app.use((error, req, res, next) => {
    if (res.headersSent) return next(error);
    res.status(error.status === 413 ? 413 : 400).json({ error: 'Nội dung yêu cầu không hợp lệ hoặc quá lớn.' });
  });
  function flush(force = false) {
    try { store.flush(now(), force); storageError = null; }
    catch (_) { storageError = 'Không ghi được dữ liệu xuống ổ đĩa. Kiểm tra dung lượng và quyền truy cập.'; }
  }
  async function collect() {
    const snapshot = { ...config, interfaces: activeInterfaces(config) }, version = revision, oldHour = store.state.lastModified ? hourKey(store.state.lastModified) : null;
    try {
      const sample = await client.poll(snapshot, now());
      if (version !== revision) return; // Ignore responses from the previous configuration.
      applySample(store.state, snapshot, sample, now());
      const complete = sample.errors.length === 0;
      status = { online: complete, error: complete ? null : sample.errors.join('; '), lastSuccess: complete ? now() : status.lastSuccess };
    } catch (_) {
      if (version !== revision) return;
      client.invalidate();
      status = { ...status, online: false, error: 'Không đọc được SNMP. Kiểm tra router và kết nối.' };
    }
    flush(oldHour !== hourKey(now()));
    try { await reporter.run(now()); }
    catch (_) { storageError = 'Không lưu được trạng thái báo cáo.'; }
  }
  function cycle() {
    if (running) return running;
    running = collect().finally(() => { running = null; });
    return running;
  }
  async function loop() {
    try { await cycle(); }
    finally { if (!stopping) timer = setTimeout(loop, 30000); }
  }
  return { app, store, reporter, cycle,
    start() { if (store.warning) console.warn(store.warning); flush(true); void loop(); },
    async stop() { stopping = true; clearTimeout(timer); if (running) await running; flush(true); if (storageError) throw new Error(storageError); }
  };
}

if (require.main === module) {
  try {
    const dashboard = createDashboard();
    const port = Number(process.env.PORT || 3001), host = process.env.HOST || '0.0.0.0';
    const server = dashboard.app.listen(port, host, () => {
      console.log(`Traffic Dashboard listening on ${host}:${port}. Admin token: DASHBOARD_ADMIN_TOKEN or DATA_DIR/.admin-token.`);
      dashboard.start();
    });
    server.on('error', error => { console.error(error.message); process.exitCode = 1; });
    for (const signal of ['SIGTERM', 'SIGINT']) process.once(signal, async () => {
      server.close();
      try { await dashboard.stop(); } catch (error) { console.error(error.message); process.exitCode = 1; }
      server.closeAllConnections();
    });
  } catch (error) { console.error(error.message); process.exitCode = 1; }
}
module.exports = { createDashboard, loadAdminToken };
