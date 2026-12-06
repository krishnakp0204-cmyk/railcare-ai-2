// Healthcare facilities near a station, from OpenStreetMap (Overpass API) – real, free, no key needed.
// Results are cached in the database for 7 days. A Google Places key could be added later for richer data.
const store = require('./store');
const { stop } = require('./train');

function km(a, b, c, d) {
  const R = 6371, t = x => x * Math.PI / 180;
  const h = Math.sin(t(c - a) / 2) ** 2 + Math.cos(t(a)) * Math.cos(t(c)) * Math.sin(t(d - b) / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}

const TYPE = { hospital: 'Hospital', clinic: 'Clinic', doctors: 'Doctor / Clinic', pharmacy: 'Pharmacy' };
const MIRRORS = ['https://overpass-api.de/api/interpreter', 'https://overpass.kumi.systems/api/interpreter'];

async function fetchOSM(lat, lon, radius = 6000) {
  const q = `[out:json][timeout:25];(nwr["amenity"~"^(hospital|clinic|doctors|pharmacy)$"](around:${radius},${lat},${lon});nwr["healthcare"="hospital"](around:${radius},${lat},${lon}););out center tags 80;`;
  for (const url of MIRRORS) {
    try {
      const r = await fetch(url, { method: 'POST', body: 'data=' + encodeURIComponent(q), headers: { 'Content-Type': 'application/x-www-form-urlencoded', 'User-Agent': 'RailCareAI-student-project' }, signal: AbortSignal.timeout(11000) });
      if (!r.ok) continue;
      const j = await r.json();
      return j.elements || [];
    } catch (e) { /* try next mirror */ }
  }
  return null;
}

function railwayUnit(s) {
  return {
    name: `Station Master – ${s.name}`, type: 'Railway Medical Unit', kind: 'railway',
    detail: 'Railway first-aid box with life-saving drugs & oxygen; on-call Railway Medical Officer; ambulance tie-up',
    distanceKm: 0, phone: '139', open247: true, lat: s.lat, lon: s.lon,
    mapsUrl: `https://www.google.com/maps/search/?api=1&query=${s.lat},${s.lon}`, source: 'Indian Railways protocol',
  };
}

async function near(stationCode) {
  const s = stop(stationCode);
  if (!s) throw new Error('Unknown station ' + stationCode);
  const cached = await store.cacheGet(stationCode, 7);
  let list, live = true;
  if (cached) list = cached;
  else {
    const els = await fetchOSM(s.lat, s.lon);
    if (els === null) { live = false; list = []; }
    else {
      const seen = new Set();
      list = els.map(e => {
        const t = e.tags || {}; const lat = e.lat ?? e.center?.lat; const lon = e.lon ?? e.center?.lon;
        const kind = t.amenity || (t.healthcare === 'hospital' ? 'hospital' : 'clinic');
        const name = t.name || t['name:en'];
        if (!name || lat == null || seen.has(name)) return null; seen.add(name);
        return {
          name, kind, type: TYPE[kind] || 'Clinic',
          distanceKm: Math.round(km(s.lat, s.lon, lat, lon) * 10) / 10,
          phone: t.phone || t['contact:phone'] || null,
          open247: t.opening_hours === '24/7' || kind === 'hospital' && t.emergency === 'yes',
          emergency: t.emergency === 'yes',
          address: [t['addr:street'], t['addr:city']].filter(Boolean).join(', ') || null,
          lat, lon, mapsUrl: `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(name)}&query_place_id=&center=${lat},${lon}`,
          source: 'OpenStreetMap',
        };
      }).filter(Boolean).sort((a, b) => a.distanceKm - b.distanceKm);
      await store.cacheSet(stationCode, list);
    }
  }
  list = list.map(f => ({ ...f, mapsUrl: `https://www.google.com/maps/search/?api=1&query=${f.lat},${f.lon}` }));
  return { station: { code: s.code, name: s.name, lat: s.lat, lon: s.lon }, live, facilities: [railwayUnit(s), ...list] };
}

// Choose the best facility for a risk level
function choose(facilities, level) {
  const rank = { HIGH: ['hospital', 'clinic', 'doctors'], MODERATE: ['clinic', 'doctors', 'hospital'], LOW: ['pharmacy', 'clinic', 'doctors'] }[level];
  for (const k of rank) {
    const f = facilities.filter(x => x.kind === k && x.distanceKm <= 8).sort((a, b) => (b.emergency - a.emergency) || a.distanceKm - b.distanceKm)[0];
    if (f) return f;
  }
  return facilities[0];
}

module.exports = { near, choose };
