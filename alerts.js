// Sends alerts to hospital and railway staff. Uses Twilio SMS if keys are set; otherwise the alert is
// recorded as "simulated" and still appears instantly on the Control Room dashboard.
const store = require('./store');

async function sms(to, body) {
  const { TWILIO_ACCOUNT_SID: sid, TWILIO_AUTH_TOKEN: tok, TWILIO_FROM_NUMBER: from } = process.env;
  if (!sid || !tok || !from || !to) return 'simulated';
  try {
    const r = await fetch(`https://api.twilio.com/2010-04-01/Accounts/${sid}/Messages.json`, {
      method: 'POST',
      headers: { Authorization: 'Basic ' + Buffer.from(sid + ':' + tok).toString('base64'), 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ To: to, From: from, Body: body.slice(0, 1500) }),
      signal: AbortSignal.timeout(10000),
    });
    return r.ok ? 'sent' : 'failed (' + r.status + ')';
  } catch (e) { return 'failed'; }
}

async function send(caseRow, passenger) {
  const msg = `RailCare AI ALERT – ${caseRow.level} RISK. Train ${passenger.train_no} Coach ${passenger.coach} Seat ${passenger.seat}. ` +
    `Patient: ${passenger.name}, ${passenger.age || '?'}y. Symptoms: ${caseRow.symptoms.slice(0, 160)}. Concern: ${caseRow.concern}. ` +
    `Arriving ${caseRow.station_name} in ~${caseRow.eta_min} min. Case #${caseRow.id}`;
  const out = [];
  for (const [type, to, channel] of [
    ['hospital', process.env.HOSPITAL_ALERT_PHONE, 'SMS'],
    ['railway', process.env.RAILWAY_ALERT_PHONE, 'SMS'],
  ]) {
    const delivery = await sms(to, msg);
    const recipient = type === 'hospital' ? (caseRow.facility_name || 'Nearest hospital') : `Station Master – ${caseRow.station_name}`;
    await store.addAlert({ case_id: caseRow.id, recipient_type: type, recipient, channel: delivery === 'simulated' ? 'Dashboard' : channel, message: msg, delivery });
    out.push({ type, recipient, delivery });
  }
  return out;
}

module.exports = { send };
