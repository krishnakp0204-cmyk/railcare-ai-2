// Live train position.
// India has no free official live-status API, so the default is a SIMULATED live position computed
// from the real timetable and the current clock (the train runs daily). A real API can be plugged in later.
const { TRAIN, STOPS } = require('./route-data');
const TOTAL = STOPS[STOPS.length - 1].arrMin;

function nowIST() { return new Date(Date.now() + 5.5 * 3600e3); } // shift so getUTC* = IST

// minutes since this run left KSR Bengaluru. offsetMin lets the demo place the train anywhere on the route.
function elapsedFor(startDateISO, offsetMin = 0) {
  const n = nowIST();
  let start;
  if (startDateISO) {
    const [y, m, d] = startDateISO.split('-').map(Number);
    start = Date.UTC(y, m - 1, d, 19, 20);
  } else {
    // pick the daily run that is currently mid-journey: departed yesterday at 19:20 (or today if after 19:20)
    const t = Date.UTC(n.getUTCFullYear(), n.getUTCMonth(), n.getUTCDate(), 19, 20);
    start = n.getTime() >= t ? t : t - 86400e3;
  }
  return Math.round((n.getTime() - start) / 60000) + offsetMin;
}

function position(opts = {}) {
  let el = elapsedFor(opts.journeyStart, opts.offsetMin || 0);
  el = Math.max(0, Math.min(el, TOTAL));
  let status, prev, next, atStation = null;
  for (let i = 0; i < STOPS.length; i++) {
    const s = STOPS[i];
    if (el >= s.arrMin && el <= s.depMin) { atStation = s; prev = s; next = STOPS[i + 1] || null; break; }
    if (el < s.arrMin) { prev = STOPS[i - 1]; next = s; break; }
  }
  if (!next && !atStation) { prev = STOPS[STOPS.length - 1]; next = null; }
  if (el >= TOTAL) status = 'Arrived at destination';
  else if (atStation) status = `Halted at ${atStation.name}`;
  else status = 'En Route';
  const idx = next ? STOPS.indexOf(next) : STOPS.length;
  const upcoming = STOPS.slice(idx, idx + 4).map(s => ({ code: s.code, name: s.name, arr: s.arr, dep: s.dep, day: s.day, km: s.km, etaMin: s.arrMin - el, haltMin: s.depMin - s.arrMin }));
  const kmDone = prev && next ? prev.km + (next.km - prev.km) * Math.min(1, Math.max(0, (el - prev.depMin) / Math.max(1, next.arrMin - prev.depMin))) : (prev ? prev.km : 0);
  return {
    train: TRAIN, status, source: 'simulated-from-timetable',
    elapsedMin: el, progressPct: Math.round((el / TOTAL) * 100), kmCovered: Math.round(kmDone), totalKm: STOPS[STOPS.length - 1].km,
    previous: prev ? { code: prev.code, name: prev.name } : null,
    atStation: atStation ? { code: atStation.code, name: atStation.name } : null,
    next: upcoming[0] || null, upcoming,
  };
}

// offset that puts the train `minsBefore` minutes before arriving at stationCode (for a predictable demo)
function offsetToReach(stationCode, minsBefore = 18, journeyStart) {
  const s = STOPS.find(x => x.code === stationCode);
  if (!s) return 0;
  return (s.arrMin - minsBefore) - elapsedFor(journeyStart, 0);
}

function stop(code) { return STOPS.find(s => s.code === code); }
module.exports = { position, offsetToReach, stop, STOPS, TRAIN };
