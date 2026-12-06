// RailCare AI – rule-based triage engine.
// Runs on the server (always) and can also run in the browser.
// Safety principle: red-flag symptoms ALWAYS give HIGH risk, whatever any AI model says.
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.RailTriage = factory();
})(typeof self !== 'undefined' ? self : this, function () {

  // Each rule: id, label shown to user, keywords (any match), weight, optional redFlag
  const RULES = [
    // ---- Red flags (immediate emergency) ----
    { id: 'sos', label: 'Emergency button pressed', kw: ['emergency button pressed'], w: 10, red: true, concern: 'Passenger pressed the emergency button' },
    { id: 'chest_pain', label: 'Chest pain / pressure', kw: ['chest pain','chest pressure','chest tightness','pain in chest','heart pain','seene mein dard','left arm pain'], w: 10, red: true, concern: 'Possible heart problem' },
    { id: 'breathing', label: 'Difficulty breathing', kw: ['difficulty breathing','breathless','short of breath','shortness of breath','cannot breathe',"can't breathe",'cant breathe','breathing problem','gasping','saans'], w: 10, red: true, concern: 'Breathing emergency' },
    { id: 'unconscious', label: 'Fainting / unconscious', kw: ['unconscious','fainted','fainting','passed out','not responding','unresponsive','collapsed','behosh'], w: 10, red: true, concern: 'Loss of consciousness' },
    { id: 'seizure', label: 'Seizure / fits', kw: ['seizure','fits','convulsion','mirgi'], w: 10, red: true, concern: 'Seizure' },
    { id: 'stroke', label: 'Stroke signs', kw: ['face drooping','slurred speech','one side weak','weakness on one side','numbness on one side','cannot speak','paralysis'], w: 10, red: true, concern: 'Possible stroke' },
    { id: 'bleeding', label: 'Heavy bleeding', kw: ['heavy bleeding','bleeding a lot','blood loss','vomiting blood','blood in vomit','coughing blood'], w: 10, red: true, concern: 'Serious bleeding' },
    { id: 'allergy', label: 'Severe allergic reaction', kw: ['throat swelling','swollen face','swelling of face','swollen lips','anaphylaxis','tongue swelling'], w: 10, red: true, concern: 'Severe allergic reaction' },
    { id: 'pregnancy_emerg', label: 'Pregnancy emergency', kw: ['labour pain','labor pain','water broke','pregnant bleeding','bleeding during pregnancy','contractions'], w: 10, red: true, concern: 'Pregnancy emergency' },
    { id: 'poison', label: 'Poisoning / bite', kw: ['poison','snake bite','snakebite','overdose','swallowed'], w: 10, red: true, concern: 'Poisoning or bite' },
    { id: 'head_injury', label: 'Head injury', kw: ['head injury','hit my head','fell and hit head','bleeding from head'], w: 9, red: true, concern: 'Head injury' },
    { id: 'confusion', label: 'Confusion / drowsiness', kw: ['confused','confusion','very drowsy','not making sense','disoriented'], w: 9, red: true, concern: 'Altered mental state' },

    // ---- Moderate ----
    { id: 'high_fever', label: 'High fever', kw: ['high fever','fever 103','fever 104','102','103','104','very high temperature'], w: 5, concern: 'High fever' },
    { id: 'fever', label: 'Fever / chills', kw: ['fever','chills','shivering','temperature','bukhar'], w: 3, concern: 'Infection' },
    { id: 'urinary', label: 'Burning / painful urination', kw: ['burning urination','burning while urinating','burning when urinating','painful urination','pain while urinating','burning urine','burning sensation while peeing','frequent urination','blood in urine'], w: 4, concern: 'Urinary tract infection' },
    { id: 'abdominal', label: 'Abdominal / stomach pain', kw: ['abdominal pain','stomach pain','stomach ache','belly pain','pain in stomach','pet dard','cramps'], w: 3, concern: 'Abdominal problem' },
    { id: 'flank', label: 'Back / side (flank) pain', kw: ['flank pain','side pain','lower back pain','back pain','kidney pain'], w: 3, concern: 'Possible kidney involvement' },
    { id: 'severe_pain', label: 'Severe pain', kw: ['severe','unbearable','worst pain','extreme pain','very bad pain'], w: 3, concern: 'Severe pain' },
    { id: 'vomiting', label: 'Vomiting', kw: ['vomiting','vomit','throwing up','ulti'], w: 3, concern: 'Dehydration risk' },
    { id: 'diarrhoea', label: 'Diarrhoea', kw: ['diarrhea','diarrhoea','loose motion','loose motions','dysentery'], w: 3, concern: 'Dehydration risk' },
    { id: 'dehydration', label: 'Dehydration signs', kw: ['very thirsty','dry mouth','dizzy','dizziness','no urine','dark urine'], w: 3, concern: 'Dehydration' },
    { id: 'headache_sev', label: 'Severe headache', kw: ['severe headache','worst headache','migraine','splitting headache'], w: 4, concern: 'Severe headache' },
    { id: 'stiff_neck', label: 'Stiff neck', kw: ['stiff neck','neck stiffness'], w: 5, concern: 'Possible meningitis (urgent)' },
    { id: 'asthma', label: 'Wheezing / asthma', kw: ['wheezing','asthma','inhaler'], w: 5, concern: 'Asthma attack' },
    { id: 'palpitations', label: 'Palpitations', kw: ['palpitations','heart racing','fast heartbeat','irregular heartbeat'], w: 5, concern: 'Heart rhythm problem' },
    { id: 'injury', label: 'Injury / fracture', kw: ['fracture','broken bone','sprain','fell down','injury','cut','wound'], w: 3, concern: 'Injury' },
    { id: 'sugar', label: 'Low / high sugar', kw: ['low sugar','hypoglycemia','sugar low','sugar high','shaking and sweating'], w: 5, concern: 'Blood sugar emergency' },

    // ---- Low ----
    { id: 'headache', label: 'Headache', kw: ['headache','head ache','sar dard'], w: 1, concern: 'Headache' },
    { id: 'cold', label: 'Cold / cough / sore throat', kw: ['cold','cough','sore throat','runny nose','sneezing'], w: 1, concern: 'Common cold' },
    { id: 'motion', label: 'Motion sickness / nausea', kw: ['motion sickness','nausea','nauseous','queasy'], w: 1, concern: 'Motion sickness' },
    { id: 'acidity', label: 'Acidity / gas', kw: ['acidity','gas','heartburn','indigestion','bloating'], w: 1, concern: 'Acidity' },
    { id: 'skin', label: 'Rash / itching', kw: ['rash','itching','itchy','insect bite'], w: 1, concern: 'Skin irritation' },
  ];

  // Combination rules: certain symptom groups together are more dangerous than each alone.
  const COMBOS = [
    { all: ['urinary','fever'], any: ['abdominal','flank','vomiting','severe_pain'], add: 6, concern: 'Possible complicated urinary tract / kidney infection (pyelonephritis) – needs a doctor soon', forceHigh: true },
    { all: ['fever','stiff_neck'], add: 8, concern: 'Possible meningitis – emergency', forceHigh: true },
    { all: ['vomiting','diarrhoea'], add: 3, concern: 'Gastroenteritis with dehydration risk' },
    { all: ['abdominal','fever'], any: ['vomiting','severe_pain'], add: 4, concern: 'Possible abdominal infection (e.g. appendicitis) – needs examination', forceHigh: true },
    { all: ['headache_sev','fever'], add: 4, concern: 'Fever with severe headache – needs evaluation' },
  ];

  function norm(s) { return (' ' + String(s || '').toLowerCase().replace(/[^a-z0-9' ]+/g, ' ').replace(/\s+/g, ' ') + ' '); }

  function assess(input) {
    const text = norm(input.symptoms);
    const age = Number(input.age) || null;
    const cond = norm(input.conditions);
    const matched = [];
    for (const r of RULES) {
      if (r.kw.some(k => text.includes(' ' + k + ' ') || text.includes(' ' + k) && k.length > 4)) matched.push(r);
    }
    // de-duplicate fever vs high fever
    const ids = new Set(matched.map(m => m.id));
    if (ids.has('high_fever')) ids.add('fever');
    if (ids.has('headache_sev')) { ids.delete('headache'); }

    let score = matched.filter(m => ids.has(m.id)).reduce((a, m) => a + m.w, 0);
    let concern = null, forceHigh = false;
    const reasons = matched.filter(m => ids.has(m.id)).map(m => m.label);
    for (const c of COMBOS) {
      if (c.all.every(i => ids.has(i)) && (!c.any || c.any.some(i => ids.has(i)))) {
        score += c.add; concern = concern || c.concern; if (c.forceHigh) forceHigh = true;
        reasons.push('Risky combination: ' + c.concern.split(' – ')[0]);
      }
    }
    const reds = matched.filter(m => m.red);
    // Risk modifiers
    const modifiers = [];
    if (age && age >= 65) { score += 2; modifiers.push('Age 65+'); }
    if (age && age <= 5) { score += 2; modifiers.push('Young child'); }
    if (/pregnan/.test(cond) || /pregnan/.test(text)) { score += 2; modifiers.push('Pregnancy'); }
    if (/diabet|heart|cardiac|kidney|asthma|copd|cancer|bp|hypertension|transplant|immun/.test(cond)) { score += 2; modifiers.push('Existing medical condition'); }

    let level;
    if (reds.length || forceHigh || score >= 14) level = 'HIGH';
    else if (score >= 3) level = 'MODERATE';
    else level = 'LOW';
    if (matched.length === 0) level = 'LOW';

    if (!concern) concern = reds[0]?.concern || matched.sort((a, b) => b.w - a.w)[0]?.concern || 'No clear concern identified';

    // Confidence: how much evidence we matched, capped. Lower when nothing matched.
    let confidence = matched.length === 0 ? 40 : Math.min(97, 62 + matched.length * 7 + (reds.length ? 10 : 0) + (forceHigh ? 8 : 0));

    const plan = planFor(level, reds.length > 0);

    return {
      level, score, confidence, concern,
      severity: plan.severity, action: plan.action, steps: plan.steps,
      reasons, modifiers, redFlags: reds.map(r => r.label),
      engine: 'rules',
      disclaimer: 'RailCare AI gives guidance and connects you to doctors. It is not a medical diagnosis.',
    };
  }

  function planFor(level, hasRed) {
    return {
      HIGH: {
        severity: 'Severe',
        action: 'Immediate medical evaluation recommended',
        steps: [
          'Alert sent to the nearest suitable hospital and to railway staff',
          'Inform the TTE / coach attendant now; call Rail Madad 139 if no staff nearby',
          'Do not eat or take new medicines unless a doctor advises',
          'Stay with a co-passenger; keep ID and any medical records ready',
          hasRed ? 'If the condition worsens, ask staff for an unscheduled stop and call 108 at the station' : 'Medical team will meet you at the next suitable station',
        ],
      },
      MODERATE: {
        severity: 'Moderate',
        action: 'See a doctor at the next major station',
        steps: [
          'A doctor / clinic near the next station has been identified',
          'Drink small sips of water or ORS regularly',
          'Inform the TTE so first-aid is available',
          'Report again immediately if symptoms get worse',
        ],
      },
      LOW: {
        severity: 'Mild',
        action: 'Self-care with pharmacy support',
        steps: [
          'Rest and stay hydrated',
          'Medicines can be collected from a pharmacy at the next station',
          'Use the railway first-aid box via the TTE if needed',
          'Report again if new or worse symptoms appear',
        ],
      },
    }[level];
  }

  return { assess, planFor, RULES };
});
