const fs = require('node:fs');
const path = require('node:path');
const { randomBytes } = require('node:crypto');
const { validDay, safeId, dayKey, shiftDay } = require('./traffic');
const { object } = require('./config');

function atomicWrite(file, content) {
  const tmp = `${file}.${randomBytes(6).toString('hex')}.tmp`;
  let fd;
  try {
    fd = fs.openSync(tmp, 'wx', 0o600);
    fs.writeFileSync(fd, content);
    fs.fsyncSync(fd);
    fs.closeSync(fd); fd = undefined;
    fs.renameSync(tmp, file);
  } finally {
    if (fd !== undefined) fs.closeSync(fd);
    if (fs.existsSync(tmp)) fs.unlinkSync(tmp);
  }
}

function validateTotals(data, hourly = false) {
  if (!object(data)) throw new Error('Invalid traffic data');
  for (const [key, row] of Object.entries(data)) {
    if (!(hourly ? /^\d{4}-\d{2}-\d{2}T([01]\d|2[0-3])$/.test(key) && validDay(key.slice(0, 10)) : validDay(key)) || !object(row)) throw new Error('Invalid traffic date');
    for (const [id, totals] of Object.entries(row)) {
      if (!safeId(id) || !object(totals) || ![totals.dl, totals.ul].every(n => typeof n === 'number' && Number.isFinite(n) && n >= 0)) throw new Error('Invalid traffic totals');
    }
  }
}
function validateState(state) {
  if (!object(state) || state.version !== 1) throw new Error('Unsupported state format');
  validateTotals(state.history); validateTotals(state.hourly, true);
  if (!object(state.counters) || !object(state.catalog) || !object(state.reports) || !object(state.reports.sent) || !object(state.reports.pending) || !validDay(state.reports.startDay)) throw new Error('Invalid checkpoint');
  if (state.lastModified !== null && (!Number.isFinite(state.lastModified) || state.lastModified < 0)) throw new Error('Invalid checkpoint time');
  for (const [id, meta] of Object.entries(state.catalog)) {
    if (!safeId(id) || !object(meta) || typeof meta.label !== 'string' || meta.label.length > 64 || !/^#[a-fA-F0-9]{6}$/.test(meta.color)) throw new Error('Invalid interface catalog');
  }
  for (const [id, counters] of Object.entries(state.counters)) {
    if (!safeId(id) || !object(counters)) throw new Error('Invalid counter ID');
    for (const [direction, entry] of Object.entries(counters)) {
      if (!['rx', 'tx'].includes(direction) || !object(entry) || typeof entry.value !== 'string' || !/^\d{1,20}$/.test(entry.value) || BigInt(entry.value) > 0xffffffffffffffffn || typeof entry.identity !== 'string' || !Number.isInteger(entry.uptime) || entry.uptime < 0 || entry.uptime > 0xffffffff) throw new Error('Invalid counter');
    }
  }
  const validReportKey = key => key.startsWith('day:') ? validDay(key.slice(4)) :
    /^month:\d{4}-(0[1-9]|1[0-2])$/.test(key) || /^year:\d{4}$/.test(key);
  for (const [key, time] of Object.entries(state.reports.sent)) {
    if (!validReportKey(key) || !Number.isFinite(time) || time < 0) throw new Error('Invalid report receipt');
  }
  for (const [key, pending] of Object.entries(state.reports.pending)) {
    if (!validReportKey(key) || !object(pending) || !Array.isArray(pending.chunks) || !pending.chunks.length || !pending.chunks.every(c => typeof c === 'string' && c.length > 0 && c.length <= 3500) || !Number.isInteger(pending.index) || pending.index < 0 || pending.index >= pending.chunks.length || !Number.isInteger(pending.attempts) || pending.attempts < 0 || !Number.isFinite(pending.nextAttempt) || pending.nextAttempt < 0) throw new Error('Invalid report outbox');
  }
  return state;
}

class Store {
  constructor(dir, now = Date.now(), flushMs = 300000) {
    this.file = path.join(dir, 'state.json');
    this.flushMs = flushMs; this.lastFlush = now; this.lastSaved = null;
    this.warning = null;
    if (fs.existsSync(this.file) || fs.existsSync(this.file + '.bak')) {
      for (const file of [this.file, this.file + '.bak']) {
        try {
          const raw = fs.readFileSync(file, 'utf8');
          this.state = validateState(JSON.parse(raw)); this.lastSaved = raw;
          if (file.endsWith('.bak')) { this.warning = 'state.json bị lỗi; đã khôi phục từ state.json.bak.'; this.needsRepair = true; }
          break;
        } catch (error) { this.loadError = error; }
      }
      if (!this.state) throw new Error('Không đọc được state.json và bản backup. Giữ nguyên file để phục hồi; không khởi tạo dữ liệu rỗng.');
    } else {
      const readLegacy = (name, hourly) => {
        const file = path.join(dir, name);
        if (!fs.existsSync(file)) return {};
        const data = JSON.parse(fs.readFileSync(file, 'utf8'));
        validateTotals(data, hourly);
        return data;
      };
      this.state = { version: 1, history: readLegacy('history.json', false), hourly: readLegacy('hourly.json', true), counters: {}, catalog: {}, lastModified: null,
        reports: { startDay: shiftDay(dayKey(now), -1), sent: {}, pending: {} } };
    }
  }
  flush(now = Date.now(), force = false) {
    if (!force && this.lastSaved && now - this.lastFlush < this.flushMs) return;
    const raw = JSON.stringify(this.state);
    if (raw !== this.lastSaved || this.needsRepair) {
      atomicWrite(this.file + '.bak', this.lastSaved || raw);
      atomicWrite(this.file, raw);
      this.lastSaved = raw;
      this.needsRepair = false;
    }
    this.lastFlush = now;
  }
}
module.exports = { Store, atomicWrite, validateState };
