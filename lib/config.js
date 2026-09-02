const { isIP } = require('node:net');
const { safeId } = require('./traffic');
const object = value => value && typeof value === 'object' && !Array.isArray(value);
const text = (value, max) => typeof value === 'string' && value.length > 0 && value.length <= max && !/[\x00-\x1f\x7f]/.test(value);

function validateConfig(value) {
  if (!object(value) || !object(value.mikrotik) || !isIP(value.mikrotik.ip)) throw new Error('IP MikroTik phải là địa chỉ IPv4 hoặc IPv6.');
  if (!text(value.mikrotik.snmp_community || 'public', 128)) throw new Error('SNMP community không hợp lệ.');
  if (!Array.isArray(value.interfaces) || value.interfaces.length < 1 || value.interfaces.length > 32) throw new Error('Cần từ 1 đến 32 đường truyền.');
  const ids = new Set(), names = new Set();
  for (const iface of value.interfaces) {
    if (!object(iface) || !safeId(iface.id) || ids.has(iface.id)) throw new Error('ID đường truyền không hợp lệ hoặc bị trùng.');
    if (!text(iface.label, 64) || !text(iface.mk_name, 128) || names.has(iface.mk_name)) throw new Error('Tên đường truyền không hợp lệ hoặc tên cổng bị trùng.');
    if (!/^#[a-fA-F0-9]{6}$/.test(iface.color)) throw new Error('Màu sắc phải có dạng #RRGGBB.');
    ids.add(iface.id); names.add(iface.mk_name);
  }
  if (value.telegram !== undefined && !object(value.telegram)) throw new Error('Cấu hình Telegram không hợp lệ.');
  for (const key of ['bot_token', 'chat_id']) {
    const field = value.telegram?.[key];
    if (field !== undefined && field !== '' && !text(field, 256)) throw new Error('Cấu hình Telegram không hợp lệ.');
  }
  return value;
}

function mergeConfig(current, body) {
  if (!object(body) || !object(body.mikrotik)) throw new Error('Thiếu cấu hình MikroTik.');
  const ip = body.mikrotik.ip === '' ? current.mikrotik.ip : body.mikrotik.ip;
  if (ip !== current.mikrotik.ip && !body.mikrotik.snmp_community) throw new Error('Đổi IP cần nhập SNMP community của router mới.');
  const next = {
    ...current,
    mikrotik: { ip, snmp_community: body.mikrotik.snmp_community || current.mikrotik.snmp_community || 'public' },
    interfaces: Array.isArray(body.interfaces) ? body.interfaces.map(i => object(i) ? ({ id: i.id, label: i.label, color: i.color, mk_name: i.mk_name }) : i) : body.interfaces
  };
  // REST credentials are obsolete and are deliberately never copied to a new host.
  return validateConfig(next);
}
module.exports = { validateConfig, mergeConfig, object };
