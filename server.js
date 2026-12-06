// RailCare AI – backend + pages in one folder (works on Vercel and locally)
const fs = require('fs');
const path = require('path');
const envFile = path.join(__dirname, '.env');
if (fs.existsSync(envFile)) for (const line of fs.readFileSync(envFile, 'utf8').split('\n')) {
  const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*?)\s*$/); if (m && m[2] && !process.env[m[1]]) process.env[m[1]] = m[2];
}

// RailCare AI – Express app. Runs locally (server.js) and on Vercel as a serverless function (api/index.js).
const express = require('express');
const store = require('./store');
const ai = require('./ai');
const train = require('./train');
const facilities = require('./facilities');
const alerts = require('./alerts');

const app = express();
app.use(express.json({ limit: '100kb' }));
// Static pages (served by Express so the project needs no folders)
const PAGES = {
  '/': ['index.html', 'text/html'], '/index.html': ['index.html', 'text/html'], '/control.html': ['control.html', 'text/html'],
  '/app.css': ['app.css', 'text/css'], '/client.js': ['client.js', 'application/javascript'],
};
const FILES = require('./pages');
app.get(Object.keys(PAGES), (req, res) => { const [f, t] = PAGES[req.path]; res.type(t).send(FILES[f]); });
app.use(async (req, res, next) => { try { await store.init(); next(); } catch (e) { console.error(e); res.status(500).json({ error: 'Database not reachable: ' + e.message }); } });

const STEP_LABEL = {
  ASSESSED: 'Symptoms assessed', EMERGENCY_DETECTED: 'Emergency detected', DOCTOR_RECOMMENDED: 'Doctor visit recommended',
  HOSPITAL_NOTIFIED: 'Hospital notified', RAILWAY_NOTIFIED: 'Railway authorities notified',
  TEAM_ASSIGNED: 'Medical team assigned', READY_AT_STATION: 'Assistance ready at next station', RESOLVED: 'Patient attended',
};
async function addEvent(caseId, step, note) {
  await store.addEvent({ case_id: caseId, step, note: note || null });
  await store.updateCase(caseId, { status: step });
}
async function caseFull(id) {
  const row = await store.getCase(id);
  if (!row) return null;
  const c = { ...row };
  c.passenger = await store.getPassenger(c.passenger_id);
  c.events = (await store.events(c.id)).map(e => ({ step: e.step, note: e.note, at: e.at, label: STEP_LABEL[e.step] || e.step }));
  c.alerts = (await store.alerts(c.id)).map(a => ({ recipient_type: a.recipient_type, recipient: a.recipient, channel: a.channel, delivery: a.delivery, at: a.at }));
  c.assessment = c.assessment_json ? JSON.parse(c.assessment_json) : null;
  delete c.assessment_json;
  return c;
}
const demoOffset = async () => Number(await store.getSetting('demoOffset')) || 0;
const wrap = fn => (req, res) => Promise.resolve(fn(req, res)).catch(e => { console.error(e); res.status(500).json({ error: e.message }); });

// ---------- API ----------
app.get('/api/health', (req, res) => res.json({ ok: true, database: store.kind, gemini: !!process.env.GEMINI_API_KEY, twilio: !!process.env.TWILIO_ACCOUNT_SID }));

app.post('/api/passengers', wrap(async (req, res) => {
  const { name, phone, age, gender, conditions, train_no = '12627', coach, seat, journey_start } = req.body || {};
  if (!name || !coach || !seat) return res.status(400).json({ error: 'Name, coach and seat are required' });
  const data = { name, phone: phone || null, age: age ? Number(age) : null, gender: gender || null, conditions: conditions || null, train_no, coach, seat, journey_start: journey_start || null };
  const existing = phone ? await store.passengerByPhone(phone) : null;
  res.json(existing ? await store.updatePassenger(existing.id, data) : await store.insertPassenger(data));
}));

app.get('/api/train/:no/status', wrap(async (req, res) => {
  if (req.params.no !== train.TRAIN.number) return res.status(404).json({ error: 'Only 12627 Karnataka Express is loaded in this prototype' });
  const off = await demoOffset();
  res.json({ ...train.position({ journeyStart: req.query.start, offsetMin: off }), demoMode: off !== 0 });
}));
app.get('/api/train/:no/route', (req, res) => res.json({ train: train.TRAIN, stops: train.STOPS }));
app.post('/api/demo/position', wrap(async (req, res) => {
  const { station, minsBefore = 18 } = req.body || {};
  const off = station ? train.offsetToReach(station, Number(minsBefore)) : 0;
  await store.setSetting('demoOffset', off);
  res.json(train.position({ offsetMin: off }));
}));

app.get('/api/facilities/:station', wrap(async (req, res) => res.json(await facilities.near(req.params.station.toUpperCase()))));

// Main flow: report symptoms -> assess -> pick facility -> alert
app.post('/api/cases', wrap(async (req, res) => {
  const { passengerId, symptoms } = req.body || {};
  const p = await store.getPassenger(passengerId);
  if (!p) return res.status(400).json({ error: 'Register passenger first' });
  if (!symptoms || symptoms.trim().length < 3) return res.status(400).json({ error: 'Please describe your symptoms' });

  const t0 = Date.now();
  const assessment = await ai.assess({ symptoms, age: p.age, conditions: p.conditions });
  const pos = train.position({ journeyStart: p.journey_start, offsetMin: await demoOffset() });
  const target = pos.upcoming[0] || null;
  let fac = null, facData = null;
  if (target) { facData = await facilities.near(target.code); fac = facilities.choose(facData.facilities, assessment.level); }

  const row = await store.insertCase({
    passenger_id: p.id, symptoms, level: assessment.level, score: assessment.score, confidence: assessment.confidence,
    concern: assessment.concern, action: assessment.action, assessment_json: JSON.stringify(assessment), engine: assessment.engine,
    station_code: target?.code || null, station_name: target?.name || null, eta_min: target?.etaMin ?? null,
    facility_name: fac?.name || null, facility_type: fac?.type || null, facility_distance_km: fac?.distanceKm ?? null,
    facility_phone: fac?.phone || null, facility_lat: fac?.lat ?? null, facility_lon: fac?.lon ?? null,
  });
  const id = row.id;
  await addEvent(id, 'ASSESSED', `${assessment.level} risk, ${assessment.confidence}% confidence (${assessment.engine})`);
  if (assessment.level === 'HIGH') {
    await addEvent(id, 'EMERGENCY_DETECTED', assessment.concern);
    const sent = await alerts.send(await store.getCase(id), p);
    await addEvent(id, 'HOSPITAL_NOTIFIED', `${sent[0].recipient} (${sent[0].delivery})`);
    await addEvent(id, 'RAILWAY_NOTIFIED', `${sent[1].recipient} (${sent[1].delivery})`);
  } else if (assessment.level === 'MODERATE') {
    await addEvent(id, 'DOCTOR_RECOMMENDED', fac ? `${fac.name}, ${fac.distanceKm} km from ${target.name}` : 'Next major station');
  }
  const full = await caseFull(id);
  full.processingMs = Date.now() - t0;
  full.facilitiesLive = facData?.live ?? false;
  res.json(full);
}));

app.get('/api/cases', wrap(async (req, res) => {
  const rows = await store.listCases(Number(req.query.limit) || 50);
  res.json(await Promise.all(rows.map(r => caseFull(r.id))));
}));
app.get('/api/cases/:id', wrap(async (req, res) => { const c = await caseFull(Number(req.params.id)); c ? res.json(c) : res.status(404).json({ error: 'Not found' }); }));

app.post('/api/cases/:id/:action', wrap(async (req, res) => {
  const id = Number(req.params.id); const c = await store.getCase(id);
  if (!c) return res.status(404).json({ error: 'Not found' });
  const { doctor, note } = req.body || {};
  const a = req.params.action;
  if (a === 'assign') {
    await store.updateCase(id, { doctor: doctor || 'Duty Medical Officer' });
    await addEvent(id, 'TEAM_ASSIGNED', `${doctor || 'Duty Medical Officer'} at ${c.facility_name || c.station_name}`);
  } else if (a === 'ready') await addEvent(id, 'READY_AT_STATION', note || `Team waiting on platform at ${c.station_name}`);
  else if (a === 'resolve') await addEvent(id, 'RESOLVED', note || 'Patient attended by medical team');
  else if (a === 'feedback') { await store.addFeedback({ case_id: id, rating: Number(req.body.rating) || null, comment: req.body.comment || null }); return res.json({ ok: true }); }
  else return res.status(400).json({ error: 'Unknown action' });
  res.json(await caseFull(id));
}));

// Analytics – computed from the stored records
app.get('/api/analytics', wrap(async (req, res) => {
  const [cases, events, fb, al] = await Promise.all([store.allCases(), store.allEvents(), store.allFeedback(), store.allAlerts()]);
  const byLevel = {}; cases.forEach(c => byLevel[c.level] = (byLevel[c.level] || 0) + 1);
  const evAt = {}; events.forEach(e => { (evAt[e.case_id] ||= {})[e.step] ||= new Date(e.at).getTime(); });
  const avgGap = (a, b) => { const g = Object.values(evAt).filter(x => x[a] && x[b]).map(x => (x[b] - x[a]) / 1000); return g.length ? g.reduce((s, v) => s + v, 0) / g.length : null; };
  const count = (arr, key) => { const m = {}; arr.forEach(x => { const k = key(x); if (k) m[k] = (m[k] || 0) + 1; }); return Object.entries(m).sort((x, y) => y[1] - x[1]); };
  const weekAgo = Date.now() - 7 * 864e5;
  const recent = cases.filter(c => new Date(c.created_at).getTime() > weekAgo);
  const days = {}; recent.forEach(c => { const d = new Date(c.created_at).toISOString().slice(0, 10); (days[d] ||= { d, n: 0, high: 0 }); days[d].n++; if (c.level === 'HIGH') days[d].high++; });
  const alertSec = avgGap('ASSESSED', 'HOSPITAL_NOTIFIED'), team = avgGap('ASSESSED', 'TEAM_ASSIGNED'), ready = avgGap('ASSESSED', 'READY_AT_STATION');
  const ratings = fb.filter(f => f.rating);
  res.json({
    totalCases: cases.length, byLevel,
    avgAlertSeconds: alertSec != null ? Math.round(alertSec * 10) / 10 : null,
    avgTeamAssignMinutes: team != null ? Math.round(team / 6) / 10 : null,
    avgReadyMinutes: ready != null ? Math.round(ready / 6) / 10 : null,
    facilityMatchRate: cases.length ? Math.round(cases.filter(c => c.facility_name).length / cases.length * 100) : null,
    satisfaction: ratings.length ? Math.round(ratings.reduce((s, f) => s + f.rating, 0) / ratings.length / 5 * 100) : null, feedbackCount: ratings.length,
    daily: Object.values(days).sort((a, b) => a.d.localeCompare(b.d)),
    stations: count(cases, c => c.station_name).slice(0, 6).map(([s, n]) => ({ s, n })),
    concerns: count(cases, c => c.concern).slice(0, 5).map(([c, n]) => ({ c, n })),
    alertStats: count(al, a => a.delivery).map(([delivery, n]) => ({ delivery, n })),
  });
}));



module.exports = app;

// Local run: `npm start` -> http://localhost:3000  (on Vercel the exported app is used instead)
if (require.main === module && !process.env.VERCEL) {
  const PORT = process.env.PORT || 3000;
  app.listen(PORT, () => console.log(`RailCare AI running -> http://localhost:${PORT}  (control room: /control.html) | database: ${store.kind}`));
}
