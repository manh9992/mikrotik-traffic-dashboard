let appConfig = { interfaces: [] };
let initialized = false;
let statusWarning = '';
const escapeHtml = value => String(value).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
async function getJSON(url, options = {}) {
  const response = await fetch(url, { signal: AbortSignal.timeout(20000), ...options });
  const data = await response.json();
  if (!response.ok) throw new Error(data.error || `HTTP ${response.status}`);
  return data;
}
function showError(message = '') {
  $('errorBanner').textContent = message;
  $('errorBanner').hidden = !message;
}

function kbToHuman(kb) {
  if (kb === 0) return '0 MB';
  if (kb < 1024) return kb.toFixed(0) + ' KB';
  if (kb < 1024 * 1024) return (kb / 1024).toFixed(1) + ' MB';
  return (kb / (1024 * 1024)).toFixed(2) + ' GB';
}
function kbToGbNum(kb) { return kb / (1024 * 1024); }

const MONTH_VI = ['Th.1','Th.2','Th.3','Th.4','Th.5','Th.6','Th.7','Th.8','Th.9','Th.10','Th.11','Th.12'];
const $ = id => document.getElementById(id);

Chart.defaults.color = '#64748b';
Chart.defaults.font.family = 'Inter, system-ui, sans-serif';

function hexToRgba(hex, alpha) {
  const r = parseInt(hex.slice(1, 3), 16), g = parseInt(hex.slice(3, 5), 16), b = parseInt(hex.slice(5, 7), 16);
  return `rgba(${r},${g},${b},${alpha})`;
}

function todayKey() { return new Date(Date.now() + 7 * 3600000).toISOString().slice(0, 10); }
function buildSummaryCards(td) {
  const sec = $('summarySection');
  sec.innerHTML = '';
  let totDl = 0, totUl = 0;
  appConfig.interfaces.forEach(iface => {
    let dl = td[iface.id] ? td[iface.id].dl : 0;
    let ul = td[iface.id] ? td[iface.id].ul : 0;
    totDl += dl; totUl += ul;
    sec.innerHTML += `
      <div class="summary-card">
        <div class="summary-isp" style="color:${escapeHtml(iface.color)}">
          <span class="isp-dot" style="background:${escapeHtml(iface.color)}"></span>${escapeHtml(iface.label)}
        </div>
        <div class="summary-row">
          <div class="summary-stat"><div class="summary-label">Hôm nay ↓</div><div class="summary-val" style="color:${escapeHtml(iface.color)}">${kbToHuman(dl)}</div></div>
          <div class="summary-stat"><div class="summary-label">Hôm nay ↑</div><div class="summary-val" style="color:${escapeHtml(iface.color)}">${kbToHuman(ul)}</div></div>
        </div>
      </div>
    `;
  });
  sec.innerHTML += `
    <div class="summary-card total-card">
      <div class="summary-isp"><span class="isp-dot total-dot"></span>Tổng cộng</div>
      <div class="summary-row">
        <div class="summary-stat"><div class="summary-label">Hôm nay ↓</div><div class="summary-val total-color">${kbToHuman(totDl)}</div></div>
        <div class="summary-stat"><div class="summary-label">Hôm nay ↑</div><div class="summary-val total-color">${kbToHuman(totUl)}</div></div>
      </div>
    </div>
  `;
}

async function fetchToday() {
  try {
    const [rData, rStatus] = await Promise.all([
      getJSON('/api/today'),
      getJSON('/api/status')
    ]);
    buildSummaryCards(rData);
    const t = rData.lastModified ? new Date(rData.lastModified.replace(' ','T') + '+07:00') : null;
    $('lastUpdate').textContent = t ? 'Cập nhật lúc ' + t.toLocaleString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh' }) : 'Chưa nhận được dữ liệu';
    statusWarning = rStatus.storageWarning || rStatus.telegramError || '';
    showError(statusWarning);
    
    if (rStatus.online) {
      $('statusBadge').classList.remove('offline');
      $('statusText').textContent = 'Online';
      $('statusBadge').title = 'Kết nối tới MikroTik ổn định';
    } else {
      $('statusBadge').classList.add('offline');
      $('statusText').textContent = 'Lỗi kết nối';
      $('statusBadge').title = rStatus.error || 'Mất kết nối tới MikroTik';
    }
    return rData;
  } catch(e) {
    $('statusBadge').classList.add('offline');
    $('statusText').textContent = 'Offline';
    $('statusBadge').title = 'Mất kết nối tới Server Dashboard';
    throw e;
  }
}

const typeNames = { hourly: 'Giờ', daily: 'Ngày', monthly: 'Tháng', yearly: 'Năm' };
const charts = {};
const filters = {};
const sorts = {};
let activeTab = 'hourly', reportOptions = null, selectedIds = [], currentReport = null, currentQuery = null, reportRequest = 0, exportQuery = null;
let settingsLoaded = false, savedInterfaces = [], interfaceNames = [], modalEpoch = 0;
const shiftDate = (key, n) => new Date(Date.parse(key + 'T00:00:00Z') + n * 86400000).toISOString().slice(0, 10);
function shiftMonth(key, n) { const [y, m] = key.split('-').map(Number); return new Date(Date.UTC(y, m - 1 + n, 1)).toISOString().slice(0, 7); }
function formatPeriod(type, key) {
  if (type === 'hourly') return key.slice(11) + ':00';
  if (type === 'daily') return key.split('-').reverse().join('/');
  if (type === 'monthly') return key.slice(5) + '/' + key.slice(0, 4);
  return key;
}
function defaults(type, preset) {
  const today = todayKey(), month = today.slice(0, 7), year = today.slice(0, 4);
  if (type === 'hourly') return { from: today, to: today, preset: 'today' };
  if (type === 'daily') return { from: shiftDate(today, 1 - Number(preset || 7)), to: today, preset: preset || '7' };
  if (type === 'monthly') return { from: preset === 'year' ? year + '-01' : shiftMonth(month, -11), to: month, preset: preset || '12' };
  return { from: reportOptions?.firstDay.slice(0, 4) || year, to: year, preset: 'all' };
}
function showFilters() {
  const f = filters[activeTab] ||= defaults(activeTab);
  const presets = activeTab === 'hourly' ? [['today', 'Hôm nay']] : activeTab === 'daily' ? [['7', '7 ngày'], ['30', '30 ngày'], ['90', '90 ngày']] : activeTab === 'monthly' ? [['12', '12 tháng gần nhất'], ['year', 'Năm hiện tại']] : [['all', 'Tất cả các năm']];
  $('reportPreset').replaceChildren(...[...presets, ['custom', 'Tùy chọn']].map(([value, label]) => new Option(label, value)));
  $('reportPreset').value = f.preset;
  const type = activeTab === 'monthly' ? 'month' : activeTab === 'yearly' ? 'number' : 'date';
  for (const id of ['reportFrom', 'reportTo']) {
    $(id).type = type; $(id).min = type === 'number' ? '2000' : type === 'month' ? '2000-01' : '2000-01-01';
    $(id).max = todayKey().slice(0, type === 'number' ? 4 : type === 'month' ? 7 : 10);
  }
  $('reportFrom').value = f.from; $('reportTo').value = f.to;
  $('reportFromLabel').textContent = activeTab === 'hourly' ? 'Ngày' : 'Từ';
  $('reportToGroup').hidden = activeTab === 'hourly';
}
function readFilters() {
  filters[activeTab] = { from: $('reportFrom').value, to: activeTab === 'hourly' ? $('reportFrom').value : $('reportTo').value, preset: $('reportPreset').value };
  return filters[activeTab];
}
function renderWanPicker() {
  $('reportWanList').replaceChildren();
  for (const iface of reportOptions.interfaces) {
    const label = document.createElement('label'); label.className = 'check-label';
    const input = document.createElement('input'); input.type = 'checkbox'; input.value = iface.id; input.checked = selectedIds.includes(iface.id);
    input.addEventListener('change', () => {
      selectedIds = [...$('reportWanList').querySelectorAll('input:checked')].map(el => el.value);
      void loadReport().catch(e => showError(e.message));
    });
    label.append(input, document.createTextNode(iface.label + (iface.archived ? ' · lịch sử' : ''))); $('reportWanList').append(label);
  }
}
function renderReport(report) {
  const type = report.type, labels = report.rows.map(r => formatPeriod(type, r.key));
  const datasets = report.interfaces.flatMap(i => ['dl', 'ul'].map((direction, index) => ({
    label: `${i.label} ${index ? '↑' : '↓'}`, data: report.rows.map(r => r.values[i.id] ? r.values[i.id][direction] / 1048576 : null),
    backgroundColor: hexToRgba(i.color, index ? 0.25 : 0.75), borderColor: i.color, borderWidth: 1, borderRadius: 3
  })));
  if (charts[type]) { charts[type].data = { labels, datasets }; charts[type].update('none'); }
  else charts[type] = new Chart($(type + 'Chart'), { type: 'bar', data: { labels, datasets }, options: {
    responsive: true, animation: false, interaction: { mode: 'index', intersect: false },
    plugins: { tooltip: { callbacks: { label: c => ` ${c.dataset.label}: ${c.parsed.y?.toFixed(3)} GB` } } },
    scales: { y: { beginAtZero: true, ticks: { callback: v => v + ' GB' } }, x: { ticks: { maxTicksLimit: 16 } } }
  } });
  renderReportTable(report);
  const total = report.totals.reduce((n, t) => n + t.dl + t.ul, 0);
  $('reportNote').textContent = `${report.range.from} → ${report.range.to} · ${report.interfaces.length} đường truyền · Tổng ${kbToHuman(total)}${report.incomplete ? ' · Chưa kết thúc kỳ' : ''}. Dấu —: chưa có dữ liệu; tổng chỉ cộng phần đã ghi nhận.`;
}
function renderReportTable(report) {
  const table = $(report.type + 'Table');
  const cols = [{ label: typeNames[report.type], key: 'time' }, ...report.interfaces.flatMap(i => [{ label: i.label + ' ↓', key: i.id + ':dl', color: i.color }, { label: i.label + ' ↑', key: i.id + ':ul', color: i.color }]), { label: 'Tổng ↓', key: 'dl', color: 'var(--total)' }, { label: 'Tổng ↑', key: 'ul', color: 'var(--total)' }, { label: 'Tổng cộng', key: 'total', color: 'var(--total)' }];
  const colorAttribute = column => column.color ? ` style="color:${escapeHtml(column.color)}"` : '';
  const value = (row, key) => {
    if (key === 'time') return row.key;
    if (key.includes(':')) { const [id, direction] = key.split(':'); return row.values[id]?.[direction] ?? null; }
    const known = Object.values(row.values).filter(Boolean);
    if (!known.length) return null;
    return known.reduce((n, t) => n + (key === 'total' ? t.dl + t.ul : t[key]), 0);
  };
  const sort = sorts[report.type] ||= { key: 'time', dir: -1 };
  const rows = [...report.rows].sort((a, b) => { const x = value(a, sort.key), y = value(b, sort.key); if (x === null) return y === null ? 0 : 1; if (y === null) return -1; return (x < y ? -1 : x > y ? 1 : 0) * sort.dir; });
  table.innerHTML = `<thead><tr>${cols.map(c => `<th class="sortable" data-column="${escapeHtml(c.key)}"${colorAttribute(c)}>${escapeHtml(c.label)}${sort.key === c.key ? (sort.dir === -1 ? ' ↓' : ' ↑') : ''}</th>`).join('')}</tr></thead><tbody>${rows.map(r => `<tr>${cols.map(c => `<td${colorAttribute(c)}>${c.key === 'time' ? escapeHtml(formatPeriod(report.type, r.key)) : value(r, c.key) === null ? '—' : kbToHuman(value(r, c.key))}</td>`).join('')}</tr>`).join('')}</tbody>`;
  table.querySelectorAll('th').forEach(th => th.addEventListener('click', () => { sorts[report.type] = { key: th.dataset.column, dir: sort.key === th.dataset.column ? -sort.dir : -1 }; renderReportTable(report); }));
}
async function loadReport() {
  if (!initialized) return;
  const type = activeTab, f = readFilters(), request = ++reportRequest;
  const query = { type, from: f.from, to: f.to, ids: selectedIds.join(',') };
  $('btnExport').disabled = true;
  const report = await getJSON('/api/report?' + new URLSearchParams(query));
  if (request !== reportRequest || type !== activeTab) return;
  currentReport = report; currentQuery = query; renderReport(report); $('btnExport').disabled = false; showError(statusWarning);
  return report;
}
document.querySelectorAll('.tab-btn').forEach(btn => btn.addEventListener('click', () => {
  activeTab = btn.dataset.tab;
  document.querySelectorAll('.tab-btn').forEach(b => b.classList.toggle('active', b === btn));
  document.querySelectorAll('.tab-pane').forEach(p => p.classList.toggle('active', p.id.toLowerCase() === 'tab' + activeTab));
  showFilters(); void loadReport().catch(e => showError(e.message));
}));
$('reportPreset').addEventListener('change', () => {
  if ($('reportPreset').value !== 'custom') filters[activeTab] = defaults(activeTab, $('reportPreset').value);
  else filters[activeTab] = { ...readFilters(), preset: 'custom' };
  showFilters(); void loadReport().catch(e => showError(e.message));
});
for (const id of ['reportFrom', 'reportTo']) $(id).addEventListener('change', () => { $('reportPreset').value = 'custom'; });
$('btnApplyRange').addEventListener('click', () => void loadReport().catch(e => showError(e.message)));
async function refresh() {
  try {
    if (!initialized) {
      [appConfig, reportOptions] = await Promise.all([getJSON('/api/config'), getJSON('/api/report-options')]);
      selectedIds = appConfig.interfaces.map(i => i.id);
      if (!selectedIds.length) selectedIds = reportOptions.interfaces.slice(0, 32).map(i => i.id);
      renderWanPicker(); initialized = true; showFilters();
    }
    const f = filters[activeTab];
    if (f?.preset !== 'custom' && $('reportPreset').value !== 'custom') { filters[activeTab] = defaults(activeTab, f?.preset); showFilters(); }
    await fetchToday(); await loadReport();
  } catch (error) { showError('Không tải được dữ liệu: ' + error.message); }
  finally { setTimeout(refresh, 30000); }
}

function closeExport() { $('exportModal').style.display = 'none'; $('btnExport').focus(); }
async function openExport() {
  try {
    const report = await loadReport(); if (!report) return;
    exportQuery = { ...currentQuery };
    $('exportDescription').textContent = `${report.title}: ${report.range.from} → ${report.range.to}. ${report.interfaces.map(i => i.label).join(', ')}.`;
    const type = report.type, inputType = type === 'monthly' ? 'month' : type === 'yearly' ? 'number' : 'date';
    let from, to;
    if (type === 'hourly') from = to = shiftDate(report.range.from, -1);
    else if (type === 'daily') { const count = Math.round((Date.parse(report.range.to) - Date.parse(report.range.from)) / 86400000) + 1; from = shiftDate(report.range.from, -count); to = shiftDate(report.range.from, -1); }
    else if (type === 'monthly') { const count = (Number(report.range.to.slice(0, 4)) - Number(report.range.from.slice(0, 4))) * 12 + Number(report.range.to.slice(5)) - Number(report.range.from.slice(5)) + 1; from = shiftMonth(report.range.from, -count); to = shiftMonth(report.range.from, -1); }
    else { from = String(Number(report.range.from) - (Number(report.range.to) - Number(report.range.from) + 1)); to = String(Number(report.range.from) - 1); }
    for (const id of ['compareFrom', 'compareTo']) { $(id).type = inputType; $(id).max = todayKey().slice(0, inputType === 'number' ? 4 : inputType === 'month' ? 7 : 10); $(id).min = inputType === 'number' ? '2000' : inputType === 'month' ? '2000-01' : '2000-01-01'; }
    $('compareFrom').value = from; $('compareTo').value = to; $('compareToGroup').hidden = type === 'hourly';
    $('includeComparison').checked = false; $('comparisonFields').hidden = true; $('alignComparison').checked = true;
    $('exportFeedback').textContent = ''; $('exportModal').style.display = 'block'; $('includeComparison').focus();
  } catch (e) { showError(e.message); }
}
$('btnExport').addEventListener('click', openExport);
$('btnCloseExport').addEventListener('click', closeExport); $('btnCancelExport').addEventListener('click', closeExport);
$('includeComparison').addEventListener('change', () => { $('comparisonFields').hidden = !$('includeComparison').checked; });
$('btnDownloadExport').addEventListener('click', async () => {
  const button = $('btnDownloadExport'); button.disabled = true; button.textContent = 'Đang tạo file…'; $('exportFeedback').textContent = '';
  try {
    const query = { ...exportQuery };
    if ($('includeComparison').checked) { query.compareFrom = $('compareFrom').value; query.compareTo = query.type === 'hourly' ? query.compareFrom : $('compareTo').value; query.align = String($('alignComparison').checked); }
    const response = await fetch('/api/export.xlsx?' + new URLSearchParams(query), { signal: AbortSignal.timeout(60000) });
    if (!response.ok) { const data = await response.json(); throw new Error(data.error || 'Không tải được báo cáo.'); }
    const blob = await response.blob(), url = URL.createObjectURL(blob), a = document.createElement('a');
    a.href = url; a.download = /filename="([^"]+)"/.exec(response.headers.get('content-disposition') || '')?.[1] || 'Traffic.xlsx';
    document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(url), 60000);
    $('exportFeedback').textContent = 'Đã tạo file Excel. Kiểm tra thư mục tải xuống của trình duyệt.';
  } catch (e) { $('exportFeedback').textContent = e.message; }
  finally { button.disabled = false; button.textContent = 'Tải file Excel'; }
});

function openSysConfigModal() {
  modalEpoch++; settingsLoaded = false; savedInterfaces = []; interfaceNames = [];
  $('cfgFeedback').textContent = ''; $('cfgIp').value = ''; $('cfgCommunity').value = ''; $('tgToken').value = ''; $('tgChat').value = '';
  $('interfaceList').replaceChildren(); $('interfaceOptions').replaceChildren();
  $('settingsFields').disabled = true; $('btnSaveConfig').disabled = true; $('btnTestConn').disabled = true;
  $('sysConfigModal').style.display = 'block'; $('cfgAdminToken').focus();
}
function closeSysConfigModal() {
  modalEpoch++; $('sysConfigModal').style.display = 'none'; settingsLoaded = false;
  for (const id of ['cfgAdminToken', 'cfgCommunity', 'tgToken', 'tgChat', 'cfgIp']) $(id).value = '';
  $('btnSysConfig').focus();
}
async function adminRequest(url, body) {
  const token = $('cfgAdminToken').value.trim(); if (!token) throw new Error('Nhập mã quản trị Dashboard trước khi thực hiện.');
  return getJSON(url, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` }, body: JSON.stringify(body) });
}
async function loadSettings() {
  const epoch = modalEpoch, button = $('btnLoadSettings'); button.disabled = true;
  try {
    const data = await adminRequest('/api/admin/settings', {}); if (epoch !== modalEpoch) return;
    savedInterfaces = data.interfaces; $('cfgIp').value = data.mikrotik.ip; $('interfaceList').replaceChildren();
    data.interfaces.forEach(i => addInterfaceRow(i));
    $('tgEnabled').checked = data.telegram.enabled; $('tgDaily').checked = data.telegram.daily; $('tgMonthly').checked = data.telegram.monthly;
    $('tgChat').value = data.telegram.chat_id; $('tgToken').value = '';
    $('tgTokenStatus').textContent = data.telegram.tokenConfigured ? 'Đã lưu token. Để trống để giữ nguyên.' : 'Chưa lưu token.';
    $('tgToken').placeholder = data.telegram.tokenConfigured ? '•••••••• · để trống nếu không đổi' : 'Nhập Bot token';
    settingsLoaded = true; $('settingsFields').disabled = false; $('btnSaveConfig').disabled = false; $('btnTestConn').disabled = false; $('cfgFeedback').textContent = 'Đã mở cấu hình.';
  } catch (e) { if (epoch === modalEpoch) $('cfgFeedback').textContent = e.message; }
  finally { button.disabled = false; }
}
function addInterfaceRow(iface) {
  const div = document.createElement('div'); div.className = 'iface-card';
  const bytes = new Uint32Array(2); crypto.getRandomValues(bytes);
  div.dataset.id = iface?.id || 'wan_' + [...bytes].map(n => n.toString(16)).join('');
  const title = document.createElement('div'); title.className = 'iface-card-heading';
  const idText = document.createElement('small'); idText.className = 'muted'; idText.textContent = 'ID: ' + div.dataset.id;
  const enabledLabel = document.createElement('label'); enabledLabel.className = 'check-label';
  const enabled = document.createElement('input'); enabled.type = 'checkbox'; enabled.className = 'if-enabled'; enabled.checked = iface?.enabled !== false;
  enabledLabel.append(enabled, document.createTextNode('Theo dõi')); title.append(idText, enabledLabel); div.append(title);
  const grid = document.createElement('div'); grid.className = 'iface-fields';
  for (const [key, cls, labelText, type] of [['label', 'if-label', 'Tên hiển thị', 'text'], ['mk_name', 'if-mk', 'Interface MikroTik', 'text'], ['color', 'if-color', 'Màu', 'color']]) {
    const group = document.createElement('label'); group.className = 'input-group'; group.append(document.createTextNode(labelText));
    const input = document.createElement('input'); input.type = type; input.className = cls; input.value = iface?.[key] || (type === 'color' ? '#3b82f6' : '');
    input.setAttribute('aria-label', labelText); input.maxLength = key === 'label' ? 64 : 128;
    if (key === 'mk_name') { input.setAttribute('list', 'interfaceOptions'); input.placeholder = 'Tìm hoặc chọn interface'; if (iface) input.readOnly = true; }
    group.append(input); grid.append(group);
  }
  div.append(grid);
  const actions = document.createElement('div'); actions.className = 'section-actions';
  const button = document.createElement('button'); button.type = 'button'; button.className = 'setup-btn';
  button.textContent = iface ? 'Đổi cổng, giữ lịch sử' : 'Bỏ đường truyền mới';
  button.addEventListener('click', () => {
    if (!iface) { div.remove(); return; }
    const input = div.querySelector('.if-mk'); input.readOnly = false; input.focus(); button.hidden = true;
  });
  actions.append(button); div.append(actions); $('interfaceList').append(div);
}
async function discoverInterfaces() {
  const epoch = modalEpoch, button = $('btnDiscover'); button.disabled = true; button.textContent = 'Đang tải…';
  try {
    const data = await adminRequest('/api/interfaces', { ip: $('cfgIp').value.trim() }); if (epoch !== modalEpoch) return;
    interfaceNames = data.interfaces.map(i => i.name); $('interfaceOptions').replaceChildren(...interfaceNames.map(name => new Option(name, name)));
    $('cfgFeedback').textContent = `Đã tải ${interfaceNames.length} interface. Bấm vào ô Interface MikroTik để tìm/chọn.`;
  } catch (e) { if (epoch === modalEpoch) $('cfgFeedback').textContent = e.message; }
  finally { button.disabled = false; button.textContent = 'Tải danh sách interface'; }
}
function telegramInput() { return { enabled: $('tgEnabled').checked, daily: $('tgDaily').checked, monthly: $('tgMonthly').checked, bot_token: $('tgToken').value.trim(), chat_id: $('tgChat').value.trim() }; }
async function saveSysConfig() {
  if (!settingsLoaded) return;
  const button = $('btnSaveConfig'), epoch = modalEpoch; button.disabled = true;
  try {
    const interfaces = [...$('interfaceList').children].map(row => ({ id: row.dataset.id, label: row.querySelector('.if-label').value.trim(), mk_name: row.querySelector('.if-mk').value.trim(), color: row.querySelector('.if-color').value, enabled: row.querySelector('.if-enabled').checked }));
    await adminRequest('/api/config', { mikrotik: { ip: $('cfgIp').value.trim(), snmp_community: $('cfgCommunity').value }, interfaces, telegram: telegramInput() });
    if (epoch !== modalEpoch) return;
    closeSysConfigModal();
    [appConfig, reportOptions] = await Promise.all([getJSON('/api/config'), getJSON('/api/report-options')]);
    selectedIds = selectedIds.filter(id => reportOptions.interfaces.some(i => i.id === id));
    if (!selectedIds.length) selectedIds = appConfig.interfaces.map(i => i.id);
    renderWanPicker(); await fetchToday(); await loadReport();
  } catch (e) { if (epoch === modalEpoch) $('cfgFeedback').textContent = e.message; else showError(e.message); }
  finally { button.disabled = !settingsLoaded; }
}
async function testConnection() {
  const epoch = modalEpoch, button = $('btnTestConn'); button.disabled = true;
  try { const data = await adminRequest('/api/test-connection', { ip: $('cfgIp').value.trim() }); if (epoch === modalEpoch) $('cfgFeedback').textContent = data.success ? data.message : data.error; }
  catch (e) { if (epoch === modalEpoch) $('cfgFeedback').textContent = e.message; }
  finally { button.disabled = !settingsLoaded; }
}
async function testTelegram() {
  const epoch = modalEpoch, button = $('btnTelegramTest'); button.disabled = true;
  try { const data = await adminRequest('/api/telegram/test', telegramInput()); if (epoch === modalEpoch) $('cfgFeedback').textContent = data.message; }
  catch (e) { if (epoch === modalEpoch) $('cfgFeedback').textContent = e.message; }
  finally { button.disabled = false; }
}
const actions = { openSysConfigModal, closeSysConfigModal, loadSettings, addInterfaceRow: () => addInterfaceRow(), saveSysConfig, testConnection, discoverInterfaces, testTelegram };
document.querySelectorAll('[data-action]').forEach(button => button.addEventListener('click', () => actions[button.dataset.action]()));
$('cfgAdminToken').addEventListener('keydown', e => { if (e.key === 'Enter') void loadSettings(); });
document.addEventListener('keydown', e => { if (e.key === 'Escape') { if ($('exportModal').style.display === 'block') closeExport(); else if ($('sysConfigModal').style.display === 'block') closeSysConfigModal(); } });
refresh();
