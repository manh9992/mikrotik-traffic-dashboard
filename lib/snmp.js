const snmp = require('net-snmp');
const { isIP } = require('node:net');
const OID = { name: '1.3.6.1.2.1.2.2.1.2', rx: '1.3.6.1.2.1.31.1.1.1.6', tx: '1.3.6.1.2.1.31.1.1.1.10', uptime: '1.3.6.1.2.1.1.3.0', discontinuity: '1.3.6.1.2.1.31.1.1.1.19' };

class SnmpClient {
  constructor(driver = snmp) { this.driver = driver; this.invalidate(); }
  invalidate() { this.mapping = Object.create(null); this.discoveredAt = 0; this.hostKey = ''; }
  request(config, operation) {
    return new Promise((resolve, reject) => {
      let session, timer, done = false;
      const finish = (error, value) => {
        if (done) return;
        done = true; clearTimeout(timer);
        try { session?.close(); } catch (_) { /* Already closed by socket error. */ }
        error ? reject(error) : resolve(value);
      };
      try {
        session = this.driver.createSession(config.ip, config.snmp_community || 'public', {
          version: this.driver.Version2c, timeout: 4000, retries: 1, transport: isIP(config.ip) === 6 ? 'udp6' : 'udp4'
        });
        session.on?.('error', error => finish(error));
        timer = setTimeout(() => finish(new Error('SNMP timeout')), 15000);
        operation(session, finish);
      } catch (error) { finish(error); }
    });
  }
  async discover(config, now) {
    const mapping = Object.create(null), errors = [];
    await this.request(config.mikrotik, (session, finish) => {
      session.subtree(OID.name, varbinds => {
        try {
          for (const vb of varbinds) {
            if (this.driver.isVarbindError(vb)) { errors.push(this.driver.varbindError(vb)); continue; }
            const index = Number(vb.oid.split('.').pop());
            if (Number.isInteger(index) && index > 0) mapping[vb.value.toString()] = index;
            if (Object.keys(mapping).length > 4096) throw new Error('Too many SNMP interfaces');
          }
        } catch (error) { finish(error); return true; }
      }, error => finish(error || (errors.length ? new Error('SNMP interface discovery failed') : null)));
    });
    this.mapping = mapping; this.discoveredAt = now;
    this.hostKey = JSON.stringify(config.mikrotik);
  }
  async listInterfaces(config, now = Date.now()) {
    await this.discover(config, now);
    return Object.entries(this.mapping).map(([name, index]) => ({ name, index })).sort((a, b) => a.name.localeCompare(b.name, 'en', { numeric: true }));
  }
  async poll(config, now = Date.now()) {
    if (JSON.stringify(config.mikrotik) !== this.hostKey || now - this.discoveredAt >= 300000) await this.discover(config, now);
    const oids = [OID.uptime], entries = new Map();
    const counters = {}, errors = [];
    for (const iface of config.interfaces) {
      const index = this.mapping[iface.mk_name];
      if (!index) { errors.push(`${iface.label}: không tìm thấy interface`); continue; }
      counters[iface.id] = { index };
      for (const kind of ['name', 'rx', 'tx', 'discontinuity']) {
        const oid = `${OID[kind]}.${index}`;
        oids.push(oid); entries.set(oid, { iface, kind });
      }
    }
    const values = await this.request(config.mikrotik, (session, finish) => session.get(oids, finish));
    const byOid = new Map(values.map(vb => [vb.oid, vb]));
    const uptime = byOid.get(OID.uptime);
    if (!uptime || this.driver.isVarbindError(uptime) || !Number.isInteger(Number(uptime.value)) || Number(uptime.value) < 0 || Number(uptime.value) > 0xffffffff) throw new Error('Không đọc được SNMP uptime.');
    const invalidNames = new Set();
    for (const [oid, { iface, kind }] of entries) {
      const vb = byOid.get(oid);
      if (!vb || this.driver.isVarbindError(vb)) {
        // ifCounterDiscontinuityTime is optional on older devices.
        if (kind !== 'discontinuity') errors.push(`${iface.label}: thiếu ${kind}`);
        if (kind === 'name') invalidNames.add(iface.id);
        continue;
      }
      try {
        if (kind === 'name') {
          if (vb.value.toString() !== iface.mk_name) { invalidNames.add(iface.id); errors.push(`${iface.label}: interface index đã đổi`); }
        } else if (kind === 'discontinuity') {
          const value = Number(vb.value);
          if (Number.isInteger(value) && value >= 0 && value <= 0xffffffff) counters[iface.id].discontinuity = value;
        } else {
          const value = Buffer.isBuffer(vb.value) ? BigInt('0x' + vb.value.toString('hex')) : BigInt(vb.value.toString());
          if (value < 0n || value > 0xffffffffffffffffn) throw new Error('Invalid counter');
          counters[iface.id][kind] = value;
        }
      } catch (_) { errors.push(`${iface.label}: ${kind} không hợp lệ`); }
    }
    for (const id of invalidNames) delete counters[id];
    if (errors.length) this.invalidate();
    return { counters, uptime: Number(uptime.value), errors };
  }
}
module.exports = { SnmpClient, OID };
