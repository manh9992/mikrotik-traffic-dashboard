let appConfig = { interfaces: [] };
let initialized = false;
let followToday = true;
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

function buildDatasets(keys, data) {
  const ds = [];
  appConfig.interfaces.forEach(iface => {
    ds.push({
      label: `${iface.label} ↓`,
      data: keys.map(k => +kbToGbNum(data[k][iface.id] ? data[k][iface.id].dl : 0).toFixed(3)),
      backgroundColor: hexToRgba(iface.color, 0.75), borderColor: iface.color,
      borderWidth: 1, borderRadius: 4, borderSkipped: false
    });
    ds.push({
      label: `${iface.label} ↑`,
      data: keys.map(k => +kbToGbNum(data[k][iface.id] ? data[k][iface.id].ul : 0).toFixed(3)),
      backgroundColor: hexToRgba(iface.color, 0.25), borderColor: hexToRgba(iface.color, 0.6),
      borderWidth: 1, borderRadius: 4, borderSkipped: false
    });
  });
  return ds;
}

function chartOptions() {
  return {
    responsive: true,
    interaction: { mode: 'index', intersect: false },
    plugins: {
      legend: { labels: { color: '#475569', font: { size: 12 }, padding: 14 } },
      tooltip: {
        backgroundColor: '#ffffff', borderColor: '#e2e8f0', borderWidth: 1,
        titleColor: '#1e293b', bodyColor: '#64748b', padding: 12,
        callbacks: { label: c => ` ${c.dataset.label}: ${c.parsed.y.toFixed(2)} GB` }
      }
    },
    scales: {
      x: { grid: { color: '#f1f5f9' }, ticks: { color: '#64748b', font: { size: 11 } } },
      y: { grid: { color: '#f1f5f9' }, ticks: { color: '#64748b', font: { size: 11 }, callback: v => v + ' GB' } }
    }
  };
}

const charts = { hourly: null, daily: null, monthly: null, yearly: null };
const rawCache = { hourly: null, daily: null, monthly: null, yearly: null };
const sortConfig = {
  hourlyTable: { col: 'date', dir: 'desc' },
  dailyTable: { col: 'date', dir: 'desc' },
  monthlyTable: { col: 'date', dir: 'desc' },
  yearlyTable: { col: 'date', dir: 'desc' }
};

function renderChart(id, labels, data, keys) {
  const ctx = $(id).getContext('2d');
  const key = id.replace('Chart','');
  if (charts[key]) charts[key].destroy();
  charts[key] = new Chart(ctx, {
    type: 'bar',
    data: { labels, datasets: buildDatasets(keys, data) },
    options: chartOptions()
  });
}

function initTableHeaders() {
  ['hourlyTable', 'dailyTable', 'monthlyTable', 'yearlyTable'].forEach(tid => {
    let typeName = tid === 'hourlyTable' ? 'Giờ' : tid === 'dailyTable' ? 'Ngày' : tid === 'monthlyTable' ? 'Tháng' : 'Năm';
    let thead = `<thead><tr><th data-sort="date" class="sortable sort-desc">${typeName} <span class="sort-icon"></span></th>`;
    appConfig.interfaces.forEach(iface => {
      thead += `<th data-sort="${escapeHtml(iface.id)}Dl" class="sortable" style="color:${escapeHtml(iface.color)}">${escapeHtml(iface.label)} (DL) <span class="sort-icon"></span></th>`;
      thead += `<th data-sort="${escapeHtml(iface.id)}Ul" class="sortable" style="color:${escapeHtml(iface.color)}">${escapeHtml(iface.label)} (UL) <span class="sort-icon"></span></th>`;
    });
    thead += `<th data-sort="totalDl" class="total-color sortable">Tổng (DL) <span class="sort-icon"></span></th>`;
    thead += `<th data-sort="totalUl" class="total-color sortable">Tổng (UL) <span class="sort-icon"></span></th>`;
    thead += `<th data-sort="total" class="total-color sortable">Tổng <span class="sort-icon"></span></th></tr></thead><tbody id="${tid}Body"></tbody>`;
    $(tid).innerHTML = thead;
  });
  
  // Attach sort listeners
  document.querySelectorAll('.sortable').forEach(th => {
    th.addEventListener('click', () => {
      const tableId = th.closest('table').id;
      const col = th.dataset.sort;
      th.closest('tr').querySelectorAll('.sortable').forEach(el => {
        if (el !== th) el.classList.remove('sort-asc', 'sort-desc');
      });
      let dir = 'desc';
      if (th.classList.contains('sort-desc')) {
        dir = 'asc'; th.classList.remove('sort-desc'); th.classList.add('sort-asc');
      } else {
        th.classList.remove('sort-asc'); th.classList.add('sort-desc');
      }
      sortConfig[tableId] = { col, dir };
      
      const tabName = tableId.replace('Table', '');
      if (rawCache[tabName]) {
        let keys = tabName === 'hourly' ? getNonEmptyKeys(rawCache.hourly) : Object.keys(rawCache[tabName]);
        keys = keys.sort();
        const lblFn = tabName==='hourly'?labelHour : tabName==='daily'?labelDay : tabName==='monthly'?labelMonth:labelYear;
        buildTableRows(tableId + 'Body', keys, rawCache[tabName], lblFn, null, '');
      }
    });
  });
}

function buildTableRows(tbodyId, keys, data, labelFn, activeKey, activeClass) {
  const tbody = $(tbodyId);
  tbody.innerHTML = '';
  const tableId = tbodyId.replace('Body', '');
  const { col, dir } = sortConfig[tableId];

  let rows = keys.map(k => {
    const d = data[k];
    let rowObj = { k, d, date: k, totalDl: 0, totalUl: 0, total: 0 };
    appConfig.interfaces.forEach(iface => {
      let dl = d[iface.id] ? d[iface.id].dl : 0;
      let ul = d[iface.id] ? d[iface.id].ul : 0;
      rowObj[`${iface.id}Dl`] = dl;
      rowObj[`${iface.id}Ul`] = ul;
      rowObj.totalDl += dl;
      rowObj.totalUl += ul;
    });
    rowObj.total = rowObj.totalDl + rowObj.totalUl;
    return rowObj;
  });
  
  rows.sort((a, b) => {
    let valA = a[col], valB = b[col];
    if (valA < valB) return dir === 'asc' ? -1 : 1;
    if (valA > valB) return dir === 'asc' ? 1 : -1;
    return 0;
  });

  rows.forEach(r => {
    const tr = document.createElement('tr');
    if (r.k === activeKey) tr.classList.add('today-row');
    let html = `<td class="${r.k === activeKey ? activeClass : ''}">${escapeHtml(labelFn(r.k))}</td>`;
    appConfig.interfaces.forEach(iface => {
      html += `<td style="color:${escapeHtml(iface.color)}">${kbToHuman(r[`${iface.id}Dl`])}</td>`;
      html += `<td style="color:${escapeHtml(iface.color)}">${kbToHuman(r[`${iface.id}Ul`])}</td>`;
    });
    html += `<td class="total-color">${kbToHuman(r.totalDl)}</td>`;
    html += `<td class="total-color">${kbToHuman(r.totalUl)}</td>`;
    html += `<td class="total-color">${kbToHuman(r.total)}</td>`;
    tr.innerHTML = html;
    tbody.appendChild(tr);
  });
}

function labelHour(k) { return k; }
function labelDay(k)  { const [y, m, d] = k.split('-'); return `${d}/${m}/${y}`; }
function labelMonth(k) { const [y, m] = k.split('-'); return `${MONTH_VI[parseInt(m)-1]} ${y}`; }
function labelYear(k) { return `Năm ${k}`; }
function todayKey() { return new Date(Date.now() + 7 * 3600000).toISOString().slice(0, 10); }
function thisMonthKey() { return todayKey().slice(0, 7); }
function thisYearKey() { return todayKey().slice(0, 4); }

function getNonEmptyKeys(raw) {
  return Object.keys(raw).filter(k => {
    let sum = 0;
    appConfig.interfaces.forEach(i => sum += (raw[k][i.id] ? raw[k][i.id].dl + raw[k][i.id].ul : 0));
    return sum > 0;
  });
}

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
    showError(rStatus.storageWarning || rStatus.telegramError || '');
    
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

async function loadHourly(dayStr) {
  const raw = await getJSON(dayStr ? `/api/hourly?day=${encodeURIComponent(dayStr)}` : '/api/hourly');
  if (dayStr && dayStr !== $('hourlyDate').value) return;
  rawCache.hourly = raw;
  if (!raw) return;
  const keys = Object.keys(raw).sort();
  renderChart('hourlyChart', keys, raw, keys);
  buildTableRows('hourlyTableBody', keys, raw, labelHour, null, '');
}

let currentDays = 7;
async function loadDaily(days) {
  currentDays = days;
  const raw = await getJSON(`/api/history?range=${days}d`);
  if (days !== currentDays) return;
  rawCache.daily = raw;
  const keys = Object.keys(raw).sort();
  const labels = keys.map(k => { const [y,m,d] = k.split('-'); return `${d}/${m}`; });
  renderChart('dailyChart', labels, raw, keys);
  buildTableRows('dailyTableBody', keys, raw, labelDay, todayKey(), 'today-label');
}

async function loadMonthly() {
  const raw = await getJSON('/api/history?range=12m');
  rawCache.monthly = raw;
  const keys = Object.keys(raw).sort();
  renderChart('monthlyChart', keys.map(labelMonth), raw, keys);
  buildTableRows('monthlyTableBody', keys, raw, labelMonth, thisMonthKey(), 'month-label');
}

async function loadYearly() {
  const raw = await getJSON('/api/history?range=1y');
  rawCache.yearly = raw;
  const keys = Object.keys(raw).sort();
  renderChart('yearlyChart', keys.map(labelYear), raw, keys);
  buildTableRows('yearlyTableBody', keys, raw, labelYear, thisYearKey(), 'year-label');
}

let activeTab = 'hourly';
document.querySelectorAll('.tab-btn').forEach(btn => {
  btn.addEventListener('click', async () => {
    document.querySelectorAll('.tab-btn').forEach(b => b.classList.remove('active'));
    document.querySelectorAll('.tab-pane').forEach(p => p.classList.remove('active'));
    btn.classList.add('active');
    activeTab = btn.dataset.tab;
    $(`tab${activeTab.charAt(0).toUpperCase()+activeTab.slice(1)}`).classList.add('active');
    $('subDaily').style.display = activeTab === 'daily' ? 'flex' : 'none';
    $('hourlyFilter').style.display = activeTab === 'hourly' ? 'flex' : 'none';
    try {
    if (activeTab === 'hourly') await loadHourly($('hourlyDate').value);
    if (activeTab === 'daily') await loadDaily(currentDays);
    if (activeTab === 'monthly') await loadMonthly();
    if (activeTab === 'yearly') await loadYearly();
    } catch (error) { showError(error.message); }
  });
});

$('hourlyDate').addEventListener('change', async (e) => {
  followToday = e.target.value === todayKey();
  try { await loadHourly(e.target.value); } catch (error) { showError(error.message); }
});
document.querySelectorAll('.range-btn').forEach(btn => {
  btn.addEventListener('click', async () => {
    document.querySelectorAll('.range-btn').forEach(b => b.classList.remove('active'));
    btn.classList.add('active');
    try { await loadDaily(parseInt(btn.dataset.days)); } catch (error) { showError(error.message); }
  });
});

async function refresh() {
  try {
    if (!initialized) {
      appConfig = await getJSON('/api/config');
      initTableHeaders();
      initialized = true;
    }
    if (followToday) $('hourlyDate').value = todayKey();
    $('hourlyDate').max = todayKey();
    await fetchToday();
    if (activeTab === 'hourly') await loadHourly($('hourlyDate').value);
    else if (activeTab === 'daily') await loadDaily(currentDays);
    else if (activeTab === 'monthly') await loadMonthly();
    else if (activeTab === 'yearly') await loadYearly();
  } catch (error) { showError('Không tải được dữ liệu: ' + error.message); }
  finally { setTimeout(refresh, 30000); }
}
refresh();

// Admin controls never insert user values as HTML.
function openSysConfigModal() {
  $('cfgIp').value = '';
  $('cfgCommunity').value = '';
  $('cfgFeedback').textContent = '';
  $('interfaceList').replaceChildren();
  appConfig.interfaces.forEach(iface => addInterfaceRow(iface));
  $('sysConfigModal').style.display = 'block';
}
function closeSysConfigModal() {
  $('sysConfigModal').style.display = 'none';
  $('cfgAdminToken').value = ''; $('cfgCommunity').value = '';
}
function addInterfaceRow(iface = null) {
  const div = document.createElement('div');
  div.className = 'iface-row';
  for (const [key, cls, placeholder, type] of [['id', 'if-id', 'wanX', 'text'], ['label', 'if-label', 'Tên hiển thị', 'text'], ['color', 'if-color', '', 'color'], ['mk_name', 'if-mk', 'ether1', 'text']]) {
    const input = document.createElement('input');
    input.type = type; input.className = cls; input.placeholder = placeholder;
    input.value = iface?.[key] || (key === 'color' ? '#000000' : '');
    input.setAttribute('aria-label', placeholder || 'Màu sắc');
    if (key === 'id' && iface) { input.readOnly = true; input.title = 'Giữ ID để liên kết lịch sử.'; }
    div.appendChild(input);
  }
  const remove = document.createElement('button');
  remove.className = 'btn-del'; remove.textContent = 'X'; remove.setAttribute('aria-label', 'Xóa đường truyền');
  remove.addEventListener('click', () => {
    if (!iface || window.confirm('Ẩn đường truyền này? Lịch sử vẫn được lưu và có thể xem lại khi thêm đúng ID.')) div.remove();
  });
  div.appendChild(remove); $('interfaceList').appendChild(div);
}
async function adminRequest(url, body) {
  const token = $('cfgAdminToken').value.trim();
  if (!token) throw new Error('Nhập mã quản trị Dashboard trước khi thực hiện.');
  return getJSON(url, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` }, body: JSON.stringify(body) });
}
async function saveSysConfig() {
  const button = $('btnSaveConfig'); button.disabled = true;
  try {
    const interfaces = Array.from(document.querySelectorAll('.iface-row'), row => ({
      id: row.querySelector('.if-id').value.trim(), label: row.querySelector('.if-label').value.trim(),
      color: row.querySelector('.if-color').value, mk_name: row.querySelector('.if-mk').value.trim()
    }));
    await adminRequest('/api/config', { mikrotik: { ip: $('cfgIp').value.trim(), snmp_community: $('cfgCommunity').value }, interfaces });
    window.location.reload();
  } catch (error) { $('cfgFeedback').textContent = error.message; }
  finally { button.disabled = false; }
}
async function testConnection() {
  const button = $('btnTestConn'); button.disabled = true; button.textContent = 'Đang kiểm tra...';
  try {
    const data = await adminRequest('/api/test-connection', { ip: $('cfgIp').value.trim() });
    $('cfgFeedback').textContent = data.success ? data.message : data.error;
  } catch (error) { $('cfgFeedback').textContent = error.message; }
  finally { button.disabled = false; button.textContent = 'Kiểm tra kết nối'; }
}
const actions = { openSysConfigModal, closeSysConfigModal, addInterfaceRow: () => addInterfaceRow(), saveSysConfig, testConnection };
document.querySelectorAll('[data-action]').forEach(button => button.addEventListener('click', () => actions[button.dataset.action]()));
