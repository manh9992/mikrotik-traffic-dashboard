const { isIP } = require('node:net');
const { safeId } = require('./traffic');
const object = value => value && typeof value === 'object' && !Array.isArray(value);
const text = (value, max) => typeof value === 'string' && value.length > 0 && value.length <= max && !/[\x00-\x1f\x7f]/.test(value);
const telegramSwitches = ['enabled', 'daily', 'monthly', 'yearly'];

function validateConfig(value) {
  if (!object(value) || !object(value.mikrotik) || !isIP(value.mikrotik.ip)) throw new Error('IP MikroTik phải là địa chỉ IPv4 hoặc IPv6.');
  if (!text(value.mikrotik.snmp_community || 'public', 128)) throw new Error('SNMP community không hợp lệ.');
  if (!Array.isArray(value.interfaces) || value.interfaces.length < 1 || value.interfaces.length > 32) throw new Error('Cần từ 1 đến 32 đường truyền.');
  const ids = new Set(), names = new Set();
  for (const iface of value.interfaces) {
    if (!object(iface) || !safeId(iface.id) || ids.has(iface.id)) throw new Error('ID đường truyền không hợp lệ hoặc bị trùng.');
    if (!text(iface.label, 64) || !text(iface.mk_name, 128) || names.has(iface.mk_name)) throw new Error('Tên đường truyền không hợp lệ hoặc tên cổng bị trùng.');
    if (!/^#[a-fA-F0-9]{6}$/.test(iface.color)) throw new Error('Màu sắc phải có dạng #RRGGBB.');
    if (iface.enabled !== undefined && typeof iface.enabled !== 'boolean') throw new Error('Trạng thái đường truyền không hợp lệ.');
    ids.add(iface.id); names.add(iface.mk_name);
  }
  if (value.telegram !== undefined && !object(value.telegram)) throw new Error('Cấu hình Telegram không hợp lệ.');
  for (const key of ['bot_token', 'chat_id']) {
    const field = value.telegram?.[key];
    if (field !== undefined && field !== '' && !text(field, 256)) throw new Error('Cấu hình Telegram không hợp lệ.');
  }
  for (const key of telegramSwitches) if (value.telegram?.[key] !== undefined && typeof value.telegram[key] !== 'boolean') throw new Error('Trạng thái Telegram không hợp lệ.');
  if (value.telegram?.enabled === true && (!value.telegram.bot_token || !value.telegram.chat_id)) throw new Error('Cần Bot token và Chat ID để bật Telegram.');
  return value;
}

function mergeTelegram(current = {}, body) {
  if (!object(body)) throw new Error('Cấu hình Telegram không hợp lệ.');
  const next = { ...current };
  if (body.bot_token !== undefined && body.bot_token !== '') {
    if (typeof body.bot_token !== 'string' || !/^\d{5,}:[A-Za-z0-9_-]{20,}$/.test(body.bot_token)) throw new Error('Bot token không đúng định dạng.');
    next.bot_token = body.bot_token;
  }
  if (body.chat_id !== undefined) {
    if (typeof body.chat_id !== 'string' || (body.chat_id !== '' && !/^(?:-?\d{1,20}|@[A-Za-z][A-Za-z0-9_]{4,31})$/.test(body.chat_id))) throw new Error('Chat ID không hợp lệ.');
    next.chat_id = body.chat_id;
  }
  for (const key of telegramSwitches) {
    if (body[key] !== undefined) {
      if (typeof body[key] !== 'boolean') throw new Error('Trạng thái Telegram không hợp lệ.');
      next[key] = body[key];
    }
  }
  if (next.enabled === true && (!next.bot_token || !next.chat_id)) throw new Error('Cần Bot token và Chat ID để bật Telegram.');
  return next;
}

function mergeConfig(current, body) {
  if (!object(body) || !object(body.mikrotik)) throw new Error('Thiếu cấu hình MikroTik.');
  const ip = body.mikrotik.ip === '' ? current.mikrotik.ip : body.mikrotik.ip;
  if (ip !== current.mikrotik.ip && !body.mikrotik.snmp_community) throw new Error('Đổi IP cần nhập SNMP community của router mới.');
  const next = {
    ...current,
    mikrotik: { ip, snmp_community: body.mikrotik.snmp_community || current.mikrotik.snmp_community || 'public' },
    interfaces: Array.isArray(body.interfaces) ? body.interfaces.map(i => object(i) ? ({ id: i.id, label: i.label, color: i.color, mk_name: i.mk_name, enabled: i.enabled ?? true }) : i) : body.interfaces,
    telegram: body.telegram === undefined ? current.telegram : mergeTelegram(current.telegram, body.telegram)
  };
  // REST credentials are obsolete and are deliberately never copied to a new host.
  return validateConfig(next);
}
const activeInterfaces = config => config.interfaces.filter(i => i.enabled !== false);
module.exports = { validateConfig, mergeConfig, mergeTelegram, activeInterfaces, object };
