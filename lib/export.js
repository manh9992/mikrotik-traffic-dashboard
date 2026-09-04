const ExcelJS = require('exceljs');
const { dayKey, hourKey, shiftDay, validDay, getHourly, localTime } = require('./traffic');
const { activeInterfaces } = require('./config');
const TITLES = { hourly: 'Giờ', daily: 'Ngày', monthly: 'Tháng', yearly: 'Năm' };
const FILE_NAMES = { hourly: 'Gio', daily: 'Ngay', monthly: 'Thang', yearly: 'Nam' };
const GB = 1048576;
const sum = rows => rows.reduce((n, r) => n + r.dl + r.ul, 0);
const date = key => new Date(key + 'T00:00:00Z');
function endMonth(month) { const [y, m] = month.split('-').map(Number); return new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10); }
function reportOptions(state, config, now = Date.now()) {
  const catalog = new Map(config.interfaces.map(i => [i.id, { ...i, archived: i.enabled === false }]));
  const add = id => { if (!catalog.has(id)) catalog.set(id, { id, label: state.catalog[id]?.label || id, color: state.catalog[id]?.color || '#64748b', archived: true }); };
  Object.keys(state.catalog).forEach(add);
  for (const row of Object.values(state.history)) Object.keys(row).forEach(add);
  for (const row of Object.values(state.hourly)) Object.keys(row).forEach(add);
  const days = [...Object.keys(state.history), ...Object.keys(state.hourly).map(k => k.slice(0, 10))].sort();
  return { interfaces: [...catalog.values()].map(({ id, label, color, archived }) => ({ id, label, color, archived })), firstDay: days[0] || dayKey(now), today: dayKey(now) };
}
function rangeFor(type, from, to, today) {
  if (!TITLES[type] || typeof from !== 'string' || typeof to !== 'string') throw new Error('Chọn loại báo cáo và khoảng thời gian hợp lệ.');
  let start, end;
  if (type === 'hourly' || type === 'daily') {
    if (!validDay(from) || !validDay(to) || (type === 'hourly' && from !== to)) throw new Error('Ngày báo cáo không hợp lệ.');
    start = from; end = to;
  } else if (type === 'monthly') {
    if (![from, to].every(s => /^\d{4}-(0[1-9]|1[0-2])$/.test(s))) throw new Error('Tháng báo cáo không hợp lệ.');
    start = from + '-01'; end = endMonth(to);
  } else {
    if (![from, to].every(s => /^\d{4}$/.test(s))) throw new Error('Năm báo cáo không hợp lệ.');
    start = from + '-01-01'; end = to + '-12-31';
  }
  if (!validDay(start) || !validDay(end) || start < '2000-01-01' || start > end || start > today || to > today.slice(0, to.length)) throw new Error('Khoảng thời gian phải từ năm 2000, đúng thứ tự và không ở tương lai.');
  if ((date(end) - date(start)) / 86400000 > (type === 'daily' ? 3659 : 36600)) throw new Error('Khoảng báo cáo quá dài (tối đa 3.660 ngày hoặc 100 năm).');
  return { from, to, start, end: end > today ? today : end, requestedEnd: end, incomplete: end >= today };
}
function periodKey(type, day) { return day.slice(0, type === 'monthly' ? 7 : type === 'yearly' ? 4 : 10); }
function collectRows(state, type, range, interfaces, now, hourLimit = null) {
  const rows = [];
  if (type === 'hourly') {
    const values = getHourly(state, interfaces, range.start, now);
    for (const [hour, row] of Object.entries(values)) {
      if (hourLimit !== null && Number(hour.slice(0, 2)) > hourLimit) break;
      const snap = state.hourly[range.start + 'T' + hour.slice(0, 2)];
      rows.push({ key: range.start + 'T' + hour.slice(0, 2), values: Object.fromEntries(interfaces.map(i => [i.id, snap?.[i.id] ? row[i.id] : null])) });
    }
    return rows;
  }
  const buckets = new Map();
  for (let day = range.start; day <= range.end; day = shiftDay(day, 1)) {
    const key = periodKey(type, day);
    if (!buckets.has(key)) buckets.set(key, { key, values: Object.fromEntries(interfaces.map(i => [i.id, null])) });
    const row = buckets.get(key);
    for (const i of interfaces) {
      const value = state.history[day]?.[i.id];
      if (!value) continue;
      row.values[i.id] ||= { dl: 0, ul: 0 };
      row.values[i.id].dl += value.dl; row.values[i.id].ul += value.ul;
    }
  }
  return [...buckets.values()];
}
function totalsFor(rows, interfaces) {
  return interfaces.map(i => {
    const known = rows.map(r => r.values[i.id]).filter(Boolean);
    return { ...i, dl: known.reduce((n, r) => n + r.dl, 0), ul: known.reduce((n, r) => n + r.ul, 0), samples: known.length };
  });
}
function makeReport(state, config, query, now = Date.now()) {
  for (const [key, value] of Object.entries(query)) if (!['type', 'from', 'to', 'ids', 'compareFrom', 'compareTo', 'align'].includes(key) || typeof value !== 'string') throw new Error('Tham số báo cáo không hợp lệ.');
  const type = query.type, today = dayKey(now), range = rangeFor(type, query.from, query.to, today);
  const catalog = reportOptions(state, config, now).interfaces;
  const ids = query.ids === undefined ? activeInterfaces(config).map(i => i.id) : query.ids.split(',');
  if (!ids.length || ids.length > 32 || new Set(ids).size !== ids.length || ids.some(id => !catalog.some(i => i.id === id))) throw new Error('Chọn từ 1 đến 32 đường truyền hợp lệ.');
  const interfaces = ids.map(id => catalog.find(i => i.id === id));
  const rows = collectRows(state, type, range, interfaces, now);
  const report = { type, title: `Báo cáo theo ${TITLES[type].toLowerCase()}`, range, interfaces, rows, totals: totalsFor(rows, interfaces), generatedAt: now, lastModified: state.lastModified, timezone: 'Asia/Ho_Chi_Minh', incomplete: range.incomplete };
  if ((query.compareFrom !== undefined) !== (query.compareTo !== undefined)) throw new Error('Cần đủ khoảng thời gian đối chiếu.');
  if (query.align !== undefined && !['true', 'false'].includes(query.align)) throw new Error('Tùy chọn so sánh không hợp lệ.');
  if (query.compareFrom !== undefined) {
    const previousRange = rangeFor(type, query.compareFrom, query.compareTo, today);
    let limit = null;
    if (query.align !== 'false' && range.incomplete) {
      if (type === 'hourly') limit = Number(hourKey(now).slice(11));
      if (type === 'daily') previousRange.end = [previousRange.end, shiftDay(previousRange.start, Math.round((date(range.end) - date(range.start)) / 86400000))].sort()[0];
      if (type === 'monthly') {
        const month = previousRange.to;
        previousRange.end = [previousRange.end, `${month}-${today.slice(8)}`, endMonth(month)].sort()[0];
      }
      if (type === 'yearly') {
        const month = `${previousRange.to}-${today.slice(5, 7)}`;
        previousRange.end = [previousRange.end, `${month}-${today.slice(8)}`, endMonth(month)].sort()[0];
      }
    }
    const previousRows = collectRows(state, type, previousRange, interfaces, now, limit);
    report.comparison = { range: previousRange, hourLimit: limit, aligned: query.align !== 'false', totals: totalsFor(previousRows, interfaces) };
  }
  return report;
}
function displayKey(type, key) {
  if (type === 'hourly') return key.slice(11) + ':00';
  if (type === 'daily') return key.split('-').reverse().join('/');
  if (type === 'monthly') return key.slice(5) + '/' + key.slice(0, 4);
  return key;
}
function workbookFor(report) {
  const book = new ExcelJS.Workbook();
  book.creator = 'MikroTik Traffic Dashboard'; book.created = new Date(report.generatedAt); book.calcProperties.fullCalcOnLoad = true;
  const numeric = '#,##0.000;[Red]-#,##0.000;0.000';
  const header = row => { row.height = 34; row.eachCell(c => { c.font = { bold: true, color: { argb: 'FFFFFFFF' } }; c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF1E293B' } }; c.alignment = { vertical: 'middle', wrapText: true }; }); };
  const totalStyle = row => { row.font = { bold: true }; row.eachCell(c => { c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFE2E8F0' } }; }); };
  const addSheet = (name, widths) => {
    const s = book.addWorksheet(name, { properties: { defaultRowHeight: 22 }, pageSetup: { orientation: 'landscape', paperSize: 9, fitToPage: true, fitToWidth: 1, fitToHeight: 0 } });
    s.columns = widths.map(width => ({ width })); s.getColumn(1).alignment = { horizontal: 'left' };
    s.headerFooter.oddFooter = '&LMikroTik Traffic Dashboard&RTrang &P / &N';
    return s;
  };
  const overview = addSheet('Tổng quan', [30, 27, 24, 24, 24]);
  overview.mergeCells('A1:E1'); overview.getCell('A1').value = report.title; overview.getCell('A1').font = { size: 20, bold: true, color: { argb: 'FF0F172A' } }; overview.getRow(1).height = 38;
  const localDate = millis => millis ? new Date(localTime(millis).slice(0, 19) + 'Z') : null;
  overview.addRow(['Khoảng được chọn', report.range.from + ' → ' + report.range.to]);
  overview.addRow(['Dữ liệu tính đến', report.range.end]);
  overview.addRow(['Xuất lúc (UTC+7)', localDate(report.generatedAt)]).getCell(2).numFmt = 'dd/mm/yyyy hh:mm:ss';
  overview.addRow(['Cập nhật dữ liệu (UTC+7)', localDate(report.lastModified)]).getCell(2).numFmt = 'dd/mm/yyyy hh:mm:ss';
  overview.addRow(['Trạng thái kỳ', report.incomplete ? 'Chưa kết thúc kỳ' : 'Đã kết thúc kỳ']);
  overview.addRow(['Đơn vị', 'GB (1 GB = 1024³ byte), cùng quy đổi với dashboard']); overview.mergeCells('B7:E7');
  overview.addRow(['Ghi chú', 'Ô trống: chưa có dữ liệu. Tổng chỉ cộng phần đã ghi nhận; thời gian mất kết nối có thể thiếu số liệu.']); overview.mergeCells('B8:E8'); overview.getCell('B8').alignment = { wrapText: true }; overview.getRow(8).height = 44;
  overview.addRow([]);
  header(overview.addRow(['Đường truyền', 'Download (GB)', 'Upload (GB)', 'Tổng cộng (GB)', 'Tỷ trọng']));
  const grand = sum(report.totals);
  report.totals.forEach(t => {
    const r = overview.addRow([`${t.label}${t.archived ? ' (lịch sử)' : ''}`, t.samples ? t.dl / GB : null, t.samples ? t.ul / GB : null, t.samples ? (t.dl + t.ul) / GB : null, grand && t.samples ? (t.dl + t.ul) / grand : null]);
    for (let c = 2; c <= 4; c++) r.getCell(c).numFmt = numeric;
    r.getCell(5).numFmt = '0.00%';
  });
  const total = overview.addRow(['Tổng kỳ']);
  for (let c = 2; c <= 4; c++) { const col = overview.getColumn(c).letter; total.getCell(c).value = { formula: `SUM(${col}11:${col}${total.number - 1})`, result: report.totals.reduce((n, r) => n + (c === 2 ? r.dl : c === 3 ? r.ul : r.dl + r.ul), 0) / GB }; total.getCell(c).numFmt = numeric; }
  totalStyle(total);
  const measuredRows = report.rows.filter(r => Object.values(r.values).some(Boolean));
  const peak = measuredRows.reduce((best, r) => !best || sum(Object.values(r.values).filter(Boolean)) > sum(Object.values(best.values).filter(Boolean)) ? r : best, null);
  overview.addRow([]); overview.addRow([`${TITLES[report.type]} sử dụng nhiều nhất`, peak ? displayKey(report.type, peak.key) : 'Chưa có dữ liệu']);
  overview.views = [{ state: 'frozen', ySplit: 10 }];

  const columns = [TITLES[report.type], ...report.interfaces.flatMap(i => [`${i.label} Download (GB)`, `${i.label} Upload (GB)`]), 'Tổng Download (GB)', 'Tổng Upload (GB)', 'Tổng cộng (GB)'];
  const detail = addSheet('Chi tiết', columns.map((_, i) => i === 0 ? 24 : 21));
  detail.mergeCells(1, 1, 1, columns.length); detail.getCell('A1').value = `${report.title} · ${report.range.from} → ${report.range.to} · UTC+7${report.incomplete ? ' · Chưa kết thúc kỳ' : ''}`; detail.getCell('A1').font = { bold: true, size: 14 }; detail.getRow(1).height = 30;
  header(detail.addRow(columns));
  for (const row of report.rows) {
    const key = row.key;
    const when = report.type === 'hourly' ? new Date(key + ':00:00Z') : date(key + (report.type === 'monthly' ? '-01' : report.type === 'yearly' ? '-01-01' : ''));
    const known = Object.values(row.values).filter(Boolean);
    const dl = known.reduce((n, t) => n + t.dl, 0) / GB, ul = known.reduce((n, t) => n + t.ul, 0) / GB;
    const r = detail.addRow([when, ...report.interfaces.flatMap(i => row.values[i.id] ? [row.values[i.id].dl / GB, row.values[i.id].ul / GB] : [null, null]), known.length ? dl : null, known.length ? ul : null, known.length ? dl + ul : null]);
    r.getCell(1).numFmt = report.type === 'hourly' ? 'dd/mm/yyyy hh:mm' : report.type === 'daily' ? 'dd/mm/yyyy' : report.type === 'monthly' ? 'mm/yyyy' : 'yyyy';
    for (let c = 2; c <= columns.length; c++) r.getCell(c).numFmt = numeric;
  }
  const last = detail.rowCount, footer = detail.addRow(['Tổng kỳ']);
  for (let c = 2; c <= columns.length; c++) {
    const col = detail.getColumn(c).letter;
    let result = 0; for (let r = 3; r <= last; r++) result += Number(detail.getCell(r, c).value) || 0;
    footer.getCell(c).value = { formula: `SUM(${col}3:${col}${last})`, result }; footer.getCell(c).numFmt = numeric;
  }
  totalStyle(footer); detail.views = [{ state: 'frozen', xSplit: 1, ySplit: 2 }];
  detail.autoFilter = { from: { row: 2, column: 1 }, to: { row: last, column: columns.length } }; detail.pageSetup.printTitlesRow = '1:2';
  if (report.comparison) {
    const cmp = addSheet('So sánh', [30, 24, 24, 24, 24]);
    cmp.mergeCells('A1:E1'); cmp.getCell('A1').value = 'SO SÁNH LƯU LƯỢNG'; cmp.getCell('A1').font = { size: 18, bold: true }; cmp.getRow(1).height = 32;
    cmp.addRow(['Kỳ đang xem', report.range.start + ' → ' + report.range.end + (report.type === 'hourly' && report.incomplete ? ` (đến ${hourKey(report.generatedAt).slice(11)}:59)` : '')]); cmp.mergeCells('B2:E2');
    cmp.addRow(['Kỳ đối chiếu', report.comparison.range.start + ' → ' + report.comparison.range.end + (report.comparison.hourLimit === null ? '' : ` (đến ${report.comparison.hourLimit}:59)`)]); cmp.mergeCells('B3:E3');
    cmp.addRow(['Lưu ý', 'Ngày/giờ hiện tại chưa hoàn tất. Ô trống: không đủ dữ liệu để so sánh.']); cmp.mergeCells('B4:E4'); cmp.getCell('B4').alignment = { wrapText: true }; cmp.getRow(4).height = 36;
    header(cmp.addRow(['Đường truyền', 'Kỳ đang xem (GB)', 'Kỳ đối chiếu (GB)', 'Tăng/giảm (GB)', 'Tăng/giảm (%)']));
    const append = (label, a, b, hasA, hasB) => {
      const r = cmp.addRow([label, hasA ? a / GB : null, hasB ? b / GB : null, hasA && hasB ? (a - b) / GB : null, hasA && hasB ? (b > 0 ? (a - b) / b : 'Không tính được %') : null]);
      for (let c = 2; c <= 4; c++) r.getCell(c).numFmt = numeric;
      r.getCell(5).numFmt = '0.00%;[Red]-0.00%;0.00%'; return r;
    };
    report.totals.forEach((a, i) => { const b = report.comparison.totals[i]; append(a.label, a.dl + a.ul, b.dl + b.ul, a.samples, b.samples); });
    totalStyle(append('Tổng kỳ', grand, sum(report.comparison.totals), report.totals.some(t => t.samples), report.comparison.totals.some(t => t.samples)));
    cmp.views = [{ state: 'frozen', ySplit: 5 }];
  }
  return book;
}
async function exportWorkbook(report) {
  return { filename: `Traffic_${FILE_NAMES[report.type]}_${report.range.from}${report.range.to !== report.range.from ? '_' + report.range.to : ''}.xlsx`, buffer: await workbookFor(report).xlsx.writeBuffer() };
}
module.exports = { reportOptions, makeReport, workbookFor, exportWorkbook, displayKey };
