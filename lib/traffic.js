const OFFSET = 7 * 3600000;
const localTime = (now = Date.now()) => new Date(now + OFFSET).toISOString();
const dayKey = now => localTime(now).slice(0, 10);
const hourKey = now => localTime(now).slice(0, 13);
const shiftDay = (day, days) => new Date(Date.parse(day + 'T00:00:00Z') + days * 86400000).toISOString().slice(0, 10);
const validDay = day => typeof day === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(day) &&
  Number.isFinite(Date.parse(day)) && new Date(day).toISOString().slice(0, 10) === day;
const safeId = id => typeof id === 'string' && /^[a-zA-Z][a-zA-Z0-9_-]{0,31}$/.test(id) && !['constructor', 'prototype', '__proto__'].includes(id);
const emptyTotals = () => ({ dl: 0, ul: 0 });

function applySample(state, config, sample, now) {
  const day = dayKey(now), hour = hourKey(now);
  state.history[day] ||= {};
  state.hourly[hour] ||= {};
  for (const iface of config.interfaces) {
    state.catalog[iface.id] = { label: iface.label, color: iface.color };
    const current = sample.counters[iface.id];
    if (!current) continue;
    const daily = state.history[day][iface.id] ||= emptyTotals();
    const previous = state.counters[iface.id] ||= {};
    for (const [direction, total] of [['rx', 'dl'], ['tx', 'ul']]) {
      if (current[direction] === undefined) continue;
      const value = BigInt(current[direction]);
      const before = previous[direction];
      const identity = `${config.mikrotik.ip}/${iface.mk_name}/${current.index}`;
      let delta = 0n;
      if (before && before.identity === identity) {
        const old = BigInt(before.value);
        // Uptime detects reboot even when the new counter already exceeds the old one.
        const uptimeWrapped = before.uptime > 0xf0000000 && sample.uptime < 0x10000000;
        const rebooted = sample.uptime < before.uptime && !uptimeWrapped;
        const reset = current.discontinuity !== undefined && before.discontinuity !== undefined && current.discontinuity !== before.discontinuity;
        delta = rebooted || reset || value < old ? value : value - old;
      }
      // Preserve sub-KiB traffic. Divide after converting, rather than truncating BigInt.
      daily[total] += Number(delta) / 1024;
      previous[direction] = { value: value.toString(), identity, uptime: sample.uptime, discontinuity: current.discontinuity };
    }
    // Legacy-compatible daily cumulative snapshots, with no cross-day baseline.
    state.hourly[hour][iface.id] = { ...daily };
  }
  state.lastModified = now;
}

function getToday(state, interfaces, now) {
  const data = { lastModified: state.lastModified ? localTime(state.lastModified).slice(0, 19).replace('T', ' ') : null };
  for (const { id } of interfaces) data[id] = state.history[dayKey(now)]?.[id] || emptyTotals();
  return data;
}

function getHourly(state, interfaces, day, now) {
  const result = {}, baseline = {};
  for (let h = 0; h < 24; h++) {
    const hh = String(h).padStart(2, '0');
    if (day === dayKey(now) && hh > localTime(now).slice(11, 13)) break;
    const snap = state.hourly[`${day}T${hh}`];
    result[`${hh}:00`] = {};
    for (const { id } of interfaces) {
      const prev = baseline[id] || emptyTotals(), cur = snap?.[id];
      result[`${hh}:00`][id] = cur ? { dl: Math.max(0, cur.dl - prev.dl), ul: Math.max(0, cur.ul - prev.ul) } : emptyTotals();
      if (cur) baseline[id] = cur;
    }
  }
  return result;
}

function getHistory(state, interfaces, range, now) {
  const today = dayKey(now), result = {};
  const match = /^(\d+)d$/.exec(range);
  if (match) {
    const days = Number(match[1]);
    if (days < 1 || days > 3660) throw new Error('Số ngày phải từ 1 đến 3660.');
    const cutoff = shiftDay(today, 1 - days);
    for (const day of Object.keys(state.history).sort()) {
      if (day >= cutoff && day <= today) result[day] = state.history[day];
    }
    return result;
  }
  if (!['12m', '1y'].includes(range)) throw new Error('Khoảng thời gian không hợp lệ.');
  const oldestMonth = new Date(Date.UTC(Number(today.slice(0, 4)), Number(today.slice(5, 7)) - 12, 1)).toISOString().slice(0, 7);
  for (const [day, totals] of Object.entries(state.history)) {
    if (day > today || (range === '12m' && day.slice(0, 7) < oldestMonth)) continue;
    const key = day.slice(0, range === '12m' ? 7 : 4);
    result[key] ||= Object.fromEntries(interfaces.map(i => [i.id, emptyTotals()]));
    for (const { id } of interfaces) {
      result[key][id].dl += totals[id]?.dl || 0;
      result[key][id].ul += totals[id]?.ul || 0;
    }
  }
  return result;
}

module.exports = { localTime, dayKey, hourKey, shiftDay, validDay, safeId, applySample, getToday, getHourly, getHistory };
