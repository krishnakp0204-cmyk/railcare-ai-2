// RailCare AI – Vercel/Node server. Passenger app + railway control room share one database.
// Database: Postgres (Supabase) when DATABASE_URL is set, otherwise in-memory (local testing only).
const fs = require('fs');
const path = require('path');
const envFile = path.join(__dirname, '.env');
if (fs.existsSync(envFile)) for (const line of fs.readFileSync(envFile, 'utf8').split('\n')) {
  const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*?)\s*$/); if (m && m[2] && !process.env[m[1]]) process.env[m[1]] = m[2];
}
const express = require('express');
const SEED = require('./seed');
const PAGE = require('./page');

const COLS = new Set(['passengers', 'cases', 'orders', 'facilities', 'settings']);
const ID = /^[A-Za-z0-9_.:@+~-]{1,120}$/;

// ---------------- storage ----------------
function memoryStore() {
  const T = {};
  const col = c => (T[c] ||= new Map());
  return {
    kind: 'memory',
    async init() { if (!col('facilities').size) SEED.forEach(f => col('facilities').set(f.id, { data: f.data, t: Date.now() })); },
    async list(c) { return [...col(c)].map(([id, v]) => ({ id, data: v.data, t: v.t })); },
    async get(c, id) { const v = col(c).get(id); return v ? v.data : null; },
    async set(c, id, data) { col(c).set(id, { data, t: Date.now() }); },
    async merge(c, id, data) { const v = col(c).get(id); if (!v) return false; col(c).set(id, { data: deepMerge(v.data, data), t: Date.now() }); return true; },
    async del(c, id) { col(c).delete(id); },
  };
}
function pgStore(url) {
  const { Pool } = require('pg');
  const pool = new Pool({ connectionString: url, max: 3, ssl: /localhost|127\.0\.0\.1/.test(url) ? false : { rejectUnauthorized: false } });
  let ready;
  return {
    kind: 'postgres',
    init() {
      return ready ||= (async () => {
        await pool.query(`CREATE TABLE IF NOT EXISTS railcare_docs (col TEXT NOT NULL, id TEXT NOT NULL, data JSONB NOT NULL, updated_at TIMESTAMPTZ DEFAULT now(), PRIMARY KEY (col, id))`);
        const { rows } = await pool.query(`SELECT count(*)::int n FROM railcare_docs WHERE col='facilities'`);
        if (!rows[0].n) for (const f of SEED) await pool.query(`INSERT INTO railcare_docs(col,id,data) VALUES('facilities',$1,$2) ON CONFLICT DO NOTHING`, [f.id, f.data]);
      })().catch(e => { ready = null; throw e; });
    },
    async list(c) { return (await pool.query(`SELECT id, data, extract(epoch from updated_at)*1000 t FROM railcare_docs WHERE col=$1`, [c])).rows; },
    async get(c, id) { const r = await pool.query(`SELECT data FROM railcare_docs WHERE col=$1 AND id=$2`, [c, id]); return r.rows[0]?.data || null; },
    async set(c, id, data) { await pool.query(`INSERT INTO railcare_docs(col,id,data,updated_at) VALUES($1,$2,$3,now()) ON CONFLICT(col,id) DO UPDATE SET data=EXCLUDED.data, updated_at=now()`, [c, id, data]); },
    async merge(c, id, data) {
      const cur = await this.get(c, id); if (!cur) return false;
      await pool.query(`UPDATE railcare_docs SET data=$3, updated_at=now() WHERE col=$1 AND id=$2`, [c, id, deepMerge(cur, data)]); return true;
    },
    async del(c, id) { await pool.query(`DELETE FROM railcare_docs WHERE col=$1 AND id=$2`, [c, id]); },
  };
}
function deepMerge(a, b) {
  const o = { ...a };
  for (const [k, v] of Object.entries(b || {})) o[k] = v && typeof v === 'object' && !Array.isArray(v) && a && typeof a[k] === 'object' && !Array.isArray(a[k]) ? deepMerge(a[k], v) : v;
  return o;
}
const store = process.env.DATABASE_URL ? pgStore(process.env.DATABASE_URL) : memoryStore();

// ---------------- app ----------------
const app = express();
app.use(express.json({ limit: '300kb' }));
const page = (req, res) => res.type('html').set('Cache-Control', 'no-store').send(PAGE);
app.get(['/', '/index.html', '/control', '/control.html'], page);
app.use('/api', async (req, res, next) => { try { await store.init(); next(); } catch (e) { console.error(e); res.status(500).json({ error: 'Database not reachable: ' + e.message }); } });
const wrap = fn => (req, res) => Promise.resolve(fn(req, res)).catch(e => { console.error(e); res.status(500).json({ error: e.message }); });
const check = (req, res) => { const { col, id } = req.params; if (!COLS.has(col) || (id !== undefined && !ID.test(id))) { res.status(400).json({ error: 'Bad path' }); return false; } return true; };

app.get('/api/health', (req, res) => res.json({ ok: true, database: store.kind, ai: !!process.env.GEMINI_API_KEY }));
// one call returns every collection the app watches (used for live polling)
app.get('/api/all', wrap(async (req, res) => {
  const cols = String(req.query.cols || '').split(',').filter(c => COLS.has(c));
  const out = {}; for (const c of cols) out[c] = await store.list(c);
  res.set('Cache-Control', 'no-store').json(out);
}));
app.get('/api/doc/:col/:id', wrap(async (req, res) => { if (!check(req, res)) return; res.json({ data: await store.get(req.params.col, req.params.id) }); }));
app.put('/api/doc/:col/:id', wrap(async (req, res) => {
  if (!check(req, res)) return; const d = req.body; if (!d || typeof d !== 'object' || Array.isArray(d)) return res.status(400).json({ error: 'Body must be an object' });
  await store.set(req.params.col, req.params.id, d); res.json({ ok: true });
}));
app.patch('/api/doc/:col/:id', wrap(async (req, res) => {
  if (!check(req, res)) return; const ok = await store.merge(req.params.col, req.params.id, req.body || {});
  ok ? res.json({ ok: true }) : res.status(404).json({ error: 'Document does not exist' });
}));
app.delete('/api/doc/:col/:id', wrap(async (req, res) => { if (!check(req, res)) return; await store.del(req.params.col, req.params.id); res.json({ ok: true }); }));

// AI triage (Gemini). The page always runs its clinical rules; AI can only raise the risk level.
app.post('/api/ai', wrap(async (req, res) => {
  const key = process.env.GEMINI_API_KEY; if (!key) return res.status(503).json({ error: 'AI not configured' });
  const model = process.env.GEMINI_MODEL || 'gemini-2.5-flash';
  const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${key}`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, signal: AbortSignal.timeout(15000),
    body: JSON.stringify({ contents: [{ parts: [{ text: String(req.body?.prompt || '').slice(0, 4000) }] }], generationConfig: { temperature: 0.1, responseMimeType: 'application/json' } }),
  });
  if (!r.ok) return res.status(502).json({ error: 'AI HTTP ' + r.status });
  const j = await r.json(); const txt = j.candidates?.[0]?.content?.parts?.[0]?.text || '';
  try { res.json(JSON.parse(txt.replace(/```json|```/g, '').trim())); } catch { res.status(502).json({ error: 'AI returned no JSON' }); }
}));

module.exports = app;
if (require.main === module && !process.env.VERCEL) {
  const PORT = process.env.PORT || 3000;
  app.listen(PORT, () => console.log(`RailCare AI -> http://localhost:${PORT}  (railway monitor: /control) | database: ${store.kind}`));
}
