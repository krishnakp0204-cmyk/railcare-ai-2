// Data layer. Two backends with the same async functions:
//  - Postgres (Supabase / Neon / Vercel Postgres) when DATABASE_URL is set  -> use this on Vercel
//  - In-memory fallback (no setup; data resets when the server restarts)
const now = () => new Date().toISOString();
const iso = v => (v instanceof Date ? v.toISOString() : v);

// ---------------------------------------------------------------- memory
function memoryStore() {
  const T = { passengers: [], cases: [], case_events: [], alerts: [], feedback: [], cache: {}, settings: {} };
  const id = t => (T[t].at(-1)?.id || 0) + 1;
  return {
    kind: 'memory',
    async init() {},
    async insertPassenger(p) { const r = { id: id('passengers'), created_at: now(), ...p }; T.passengers.push(r); return r; },
    async updatePassenger(pid, p) { const r = T.passengers.find(x => x.id === pid); Object.assign(r, p); return r; },
    async getPassenger(pid) { return T.passengers.find(x => x.id === Number(pid)) || null; },
    async passengerByPhone(ph) { return [...T.passengers].reverse().find(x => x.phone === ph) || null; },
    async insertCase(c) { const r = { id: id('cases'), status: 'ASSESSED', doctor: null, created_at: now(), updated_at: now(), ...c }; T.cases.push(r); return r; },
    async updateCase(cid, f) { const r = T.cases.find(x => x.id === cid); Object.assign(r, f, { updated_at: now() }); return r; },
    async getCase(cid) { return T.cases.find(x => x.id === Number(cid)) || null; },
    async listCases(limit = 50) { return [...T.cases].reverse().slice(0, limit); },
    async allCases() { return T.cases; },
    async addEvent(e) { T.case_events.push({ id: id('case_events'), at: now(), ...e }); },
    async events(cid) { return T.case_events.filter(e => e.case_id === cid); },
    async allEvents() { return T.case_events; },
    async addAlert(a) { T.alerts.push({ id: id('alerts'), at: now(), ...a }); },
    async alerts(cid) { return T.alerts.filter(a => a.case_id === cid); },
    async allAlerts() { return T.alerts; },
    async addFeedback(f) { T.feedback.push({ id: id('feedback'), at: now(), ...f }); },
    async allFeedback() { return T.feedback; },
    async cacheGet(k, maxAgeDays) { const c = T.cache[k]; return c && Date.now() - c.t < maxAgeDays * 864e5 ? c.v : null; },
    async cacheSet(k, v) { T.cache[k] = { v, t: Date.now() }; },
    async getSetting(k) { return T.settings[k] ?? null; },
    async setSetting(k, v) { T.settings[k] = v; },
  };
}

// ---------------------------------------------------------------- postgres
function pgStore(url) {
  const { Pool } = require('pg');
  const pool = new Pool({ connectionString: url, max: 3, ssl: /localhost|127\.0\.0\.1/.test(url) ? false : { rejectUnauthorized: false } });
  const q = async (sql, params = []) => (await pool.query(sql, params)).rows.map(r => { for (const k in r) r[k] = iso(r[k]); return r; });
  const one = async (sql, p) => (await q(sql, p))[0] || null;
  const ins = (table, obj) => {
    const keys = Object.keys(obj);
    return one(`INSERT INTO ${table}(${keys.join(',')}) VALUES(${keys.map((_, i) => '$' + (i + 1)).join(',')}) RETURNING *`, keys.map(k => obj[k]));
  };
  const upd = (table, idv, obj, extra = '') => {
    const keys = Object.keys(obj);
    return one(`UPDATE ${table} SET ${keys.map((k, i) => `${k}=$${i + 2}`).join(',')}${extra} WHERE id=$1 RETURNING *`, [idv, ...keys.map(k => obj[k])]);
  };
  let ready;
  return {
    kind: 'postgres',
    init() {
      return ready ||= pool.query(`
        CREATE TABLE IF NOT EXISTS passengers (id SERIAL PRIMARY KEY, name TEXT NOT NULL, phone TEXT, age INT, gender TEXT, conditions TEXT,
          train_no TEXT NOT NULL, coach TEXT, seat TEXT, journey_start TEXT, created_at TIMESTAMPTZ DEFAULT now());
        CREATE TABLE IF NOT EXISTS cases (id SERIAL PRIMARY KEY, passenger_id INT NOT NULL REFERENCES passengers(id), symptoms TEXT NOT NULL,
          level TEXT, score INT, confidence INT, concern TEXT, action TEXT, assessment_json TEXT, engine TEXT,
          station_code TEXT, station_name TEXT, eta_min INT, facility_name TEXT, facility_type TEXT, facility_distance_km REAL,
          facility_phone TEXT, facility_lat DOUBLE PRECISION, facility_lon DOUBLE PRECISION, doctor TEXT, status TEXT DEFAULT 'ASSESSED',
          created_at TIMESTAMPTZ DEFAULT now(), updated_at TIMESTAMPTZ DEFAULT now());
        CREATE TABLE IF NOT EXISTS case_events (id SERIAL PRIMARY KEY, case_id INT NOT NULL REFERENCES cases(id), step TEXT NOT NULL, note TEXT, at TIMESTAMPTZ DEFAULT clock_timestamp());
        CREATE TABLE IF NOT EXISTS alerts (id SERIAL PRIMARY KEY, case_id INT NOT NULL REFERENCES cases(id), recipient_type TEXT, recipient TEXT,
          channel TEXT, message TEXT, delivery TEXT, at TIMESTAMPTZ DEFAULT now());
        CREATE TABLE IF NOT EXISTS feedback (id SERIAL PRIMARY KEY, case_id INT REFERENCES cases(id), rating INT, comment TEXT, at TIMESTAMPTZ DEFAULT now());
        CREATE TABLE IF NOT EXISTS facilities_cache (station_code TEXT PRIMARY KEY, json TEXT, fetched_at TIMESTAMPTZ DEFAULT now());
        CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT);
      `).catch(e => { ready = null; throw e; });
    },
    insertPassenger: p => ins('passengers', p),
    updatePassenger: (id, p) => upd('passengers', id, p),
    getPassenger: id => one('SELECT * FROM passengers WHERE id=$1', [Number(id)]),
    passengerByPhone: ph => one('SELECT * FROM passengers WHERE phone=$1 ORDER BY id DESC LIMIT 1', [ph]),
    insertCase: c => ins('cases', c),
    updateCase: (id, f) => upd('cases', id, f, ', updated_at=now()'),
    getCase: id => one('SELECT * FROM cases WHERE id=$1', [Number(id)]),
    listCases: (limit = 50) => q('SELECT * FROM cases ORDER BY id DESC LIMIT $1', [limit]),
    allCases: () => q('SELECT * FROM cases'),
    addEvent: e => ins('case_events', e),
    events: id => q('SELECT * FROM case_events WHERE case_id=$1 ORDER BY id', [id]),
    allEvents: () => q('SELECT * FROM case_events ORDER BY id'),
    addAlert: a => ins('alerts', a),
    alerts: id => q('SELECT * FROM alerts WHERE case_id=$1 ORDER BY id', [id]),
    allAlerts: () => q('SELECT * FROM alerts'),
    addFeedback: f => ins('feedback', f),
    allFeedback: () => q('SELECT * FROM feedback'),
    async cacheGet(k, days) { const r = await one(`SELECT json FROM facilities_cache WHERE station_code=$1 AND fetched_at > now() - ($2 || ' days')::interval`, [k, String(days)]); return r ? JSON.parse(r.json) : null; },
    cacheSet: (k, v) => q(`INSERT INTO facilities_cache(station_code,json,fetched_at) VALUES($1,$2,now()) ON CONFLICT(station_code) DO UPDATE SET json=EXCLUDED.json, fetched_at=now()`, [k, JSON.stringify(v)]),
    async getSetting(k) { const r = await one('SELECT value FROM settings WHERE key=$1', [k]); return r ? JSON.parse(r.value) : null; },
    setSetting: (k, v) => q(`INSERT INTO settings(key,value) VALUES($1,$2) ON CONFLICT(key) DO UPDATE SET value=EXCLUDED.value`, [k, JSON.stringify(v)]),
  };
}

const store = process.env.DATABASE_URL ? pgStore(process.env.DATABASE_URL) : memoryStore();
module.exports = store;
