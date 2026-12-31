const TrafficUnits = (() => {
  const KB_PER_MB = 1024;
  const KB_PER_GB = KB_PER_MB * 1024;
  const KB_PER_TB = KB_PER_GB * 1024;

  function formatLargeTraffic(kb, gbDecimals = 2) {
    if (kb >= KB_PER_TB) return (kb / KB_PER_TB).toFixed(2) + ' TB';
    const gb = kb / KB_PER_GB;
    return (gbDecimals === null ? gb : gb.toFixed(gbDecimals)) + ' GB';
  }

  function formatTraffic(kb) {
    if (kb === 0) return '0 MB';
    if (kb < KB_PER_MB) return kb.toFixed(0) + ' KB';
    if (kb < KB_PER_GB) return (kb / KB_PER_MB).toFixed(1) + ' MB';
    return formatLargeTraffic(kb);
  }

  return { KB_PER_GB, formatTraffic, formatLargeTraffic };
})();

if (typeof module !== 'undefined') module.exports = TrafficUnits;
