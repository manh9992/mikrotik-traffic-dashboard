const https = require('node:https');
const { dayKey, shiftDay, localTime } = require('./traffic');
const { formatLargeTraffic } = require('../public/traffic-units');
const reportKinds = {
  day: { label: 'ngày', setting: 'daily' },
  month: { label: 'tháng', setting: 'monthly' },
  year: { label: 'năm', setting: 'yearly' }
};

function sendTelegram(config, message, transport = https) {
  return new Promise((resolve, reject) => {
    const data = JSON.stringify({ chat_id: config.chat_id, text: message });
    let req, timer, settled = false;
    const finish = error => {
      if (settled) return;
      settled = true; clearTimeout(timer);
      error ? reject(error) : resolve();
    };
    try {
      req = transport.request({ hostname: 'api.telegram.org', port: 443, family: 4,
        path: `/bot${config.bot_token}/sendMessage`, method: 'POST',
        headers: { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(data) }
      }, res => {
        let body = '';
        res.on('data', chunk => {
          body += chunk;
          if (body.length > 65536) { finish(new Error('Telegram response too large')); req.destroy(); }
        });
        res.on('error', () => finish(new Error('Telegram connection interrupted')));
        res.on('aborted', () => finish(new Error('Telegram response interrupted')));
        res.on('end', () => {
          try {
            const json = JSON.parse(body);
            if (res.statusCode >= 200 && res.statusCode < 300 && json.ok === true) finish();
            else {
              const error = new Error(`Telegram từ chối báo cáo (HTTP ${res.statusCode}).`);
              error.retryAfter = Math.max(0, Number(json.parameters?.retry_after) || 0);
              finish(error);
            }
          } catch (_) { finish(new Error('Telegram response invalid')); }
        });
      });
      req.on('error', () => finish(new Error('Không kết nối được Telegram.')));
      timer = setTimeout(() => { finish(new Error('Telegram timeout')); req.destroy(); }, 10000);
      req.end(data);
    } catch (_) { finish(new Error('Không tạo được yêu cầu Telegram.')); }
  });
}

function buildReport(state, key, interfaces) {
  const [kind, period] = key.split(':');
  const totals = {}, labels = { ...state.catalog };
  for (const iface of interfaces) labels[iface.id] = iface;
  for (const [day, row] of Object.entries(state.history)) {
    if (kind === 'day' ? day !== period : !day.startsWith(period + '-')) continue;
    for (const [id, value] of Object.entries(row)) {
      totals[id] ||= { dl: 0, ul: 0 };
      totals[id].dl += value.dl; totals[id].ul += value.ul;
    }
  }
  const displayPeriod = period.split('-').reverse().join('/');
  const lines = [`📊 Báo cáo lưu lượng ${reportKinds[kind].label} ${displayPeriod}`];
  let dl = 0, ul = 0;
  for (const [id, row] of Object.entries(totals)) {
    dl += row.dl; ul += row.ul;
    const label = String(labels[id]?.label || id).slice(0, 64);
    lines.push(`🌐 ${label}: ⬇ ${formatLargeTraffic(row.dl)}  ⬆ ${formatLargeTraffic(row.ul)}`);
  }
  lines.push(`📦 Tổng: ⬇ ${formatLargeTraffic(dl)}  ⬆ ${formatLargeTraffic(ul)}`,
    `💾 Tổng cộng: ${formatLargeTraffic(dl + ul)}`);
  const chunks = [''];
  for (const line of lines) {
    if (chunks.at(-1).length + line.length + 1 > 3500) chunks.push('');
    chunks[chunks.length - 1] += line + '\n';
  }
  return chunks;
}

class Reporter {
  constructor(store, getConfig, send = sendTelegram) { this.store = store; this.getConfig = getConfig; this.send = send; this.busy = false; this.error = null; }
  async run(now = Date.now()) {
    if (this.busy) return { busy: true, sent: 0 };
    const config = this.getConfig();
    if (config.telegram?.enabled === false || !config.telegram?.bot_token || !config.telegram?.chat_id) return { disabled: true, sent: 0 };
    this.busy = true;
    try {
      const state = this.store.state, reports = state.reports, today = dayKey(now);
      const time = localTime(now).slice(11, 16);
      const historyDays = Object.keys(state.history);
      const days = new Set(historyDays.filter(day => day >= reports.startDay && day < today));
      days.add(shiftDay(today, -1));
      const keys = [...days].sort().map(day => `day:${day}`);
      const months = [...new Set(historyDays.filter(day => day >= reports.startDay && day.slice(0, 7) < today.slice(0, 7)).map(day => day.slice(0, 7)))].sort();
      if (today.slice(8) !== '01' || time >= '00:01') keys.push(...months.map(month => `month:${month}`));
      if (config.telegram.yearly === true) {
        const currentYear = today.slice(0, 4);
        const dueDay = `${currentYear}-01-01`;
        const previousYear = shiftDay(dueDay, -1).slice(0, 4);
        if (dueDay >= reports.startDay && (today > dueDay || time >= '00:02') &&
            historyDays.some(day => day.startsWith(previousYear + '-'))) {
          keys.unshift(`year:${previousYear}`);
        }
      }
      // Persistent outbox freezes report content and acknowledges each chunk separately.
      let sent = 0;
      for (const key of [...new Set([...Object.keys(reports.pending), ...keys])]) {
        const { setting } = reportKinds[key.split(':', 1)[0]];
        if (setting === 'yearly' ? config.telegram.yearly !== true : config.telegram[setting] === false) continue;
        if (reports.sent[key]) continue;
        const pending = reports.pending[key] ||= { chunks: buildReport(state, key, config.interfaces), index: 0, attempts: 0, nextAttempt: 0 };
        if (pending.nextAttempt > now) continue;
        this.store.flush(now, true);
        try {
          await this.send(config.telegram, pending.chunks[pending.index]);
        } catch (error) {
          pending.attempts++;
          pending.nextAttempt = now + Math.max(Math.min(3600000, 30000 * 2 ** Math.min(pending.attempts - 1, 7)), (error.retryAfter || 0) * 1000);
          this.error = error.message;
          this.store.flush(now, true);
          return { sent, pending: true, error: this.error };
        }
        pending.index++; pending.attempts = 0; pending.nextAttempt = 0;
        if (pending.index >= pending.chunks.length) { reports.sent[key] = now; delete reports.pending[key]; }
        this.error = null; sent++;
        this.store.flush(now, true);
        // Bound Telegram traffic, including catch-up after a long outage.
        break;
      }
      return { sent, pending: Object.keys(reports.pending).length > 0 };
    } finally { this.busy = false; }
  }
}
module.exports = { Reporter, buildReport, sendTelegram };
