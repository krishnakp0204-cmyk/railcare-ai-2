// Optional Gemini layer. The rule engine always runs first; Gemini can only RAISE the risk, never lower it.
const triage = require('./triage');
const ORDER = { LOW: 0, MODERATE: 1, HIGH: 2 };

async function geminiAssess(input) {
  const key = process.env.GEMINI_API_KEY;
  if (!key) return null;
  const model = process.env.GEMINI_MODEL || 'gemini-2.5-flash';
  const prompt = `You are a medical triage assistant for passengers on an Indian train. You do NOT diagnose.
Passenger: age ${input.age || 'unknown'}, existing conditions: ${input.conditions || 'none'}.
Symptoms (passenger's words): """${String(input.symptoms).slice(0, 1500)}"""
Return ONLY JSON: {"level":"LOW|MODERATE|HIGH","concern":"short phrase","summary":"1-2 simple sentences for the passenger","confidence":0-100}
Use HIGH for anything that may need a doctor within 1-2 hours or is potentially life-threatening.`;
  try {
    const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${key}`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ contents: [{ parts: [{ text: prompt }] }], generationConfig: { temperature: 0.1, responseMimeType: 'application/json' } }),
      signal: AbortSignal.timeout(12000),
    });
    if (!r.ok) throw new Error('Gemini HTTP ' + r.status);
    const j = await r.json();
    const txt = j.candidates?.[0]?.content?.parts?.[0]?.text || '';
    const out = JSON.parse(txt.replace(/```json|```/g, '').trim());
    if (!ORDER.hasOwnProperty(out.level)) return null;
    return out;
  } catch (e) {
    console.warn('[ai] Gemini unavailable, using rules only:', e.message);
    return null;
  }
}

async function assess(input) {
  const rules = triage.assess(input);
  const ai = await geminiAssess(input);
  if (!ai) return rules;
  const final = { ...rules, engine: 'rules+gemini', aiSummary: ai.summary || null };
  if (ORDER[ai.level] > ORDER[rules.level]) {
    // AI escalates -> take the higher level and its plan
    const p = triage.planFor(ai.level, false);
    Object.assign(final, { level: ai.level, severity: p.severity, action: p.action, steps: p.steps, concern: ai.concern || rules.concern });
    final.reasons = [...rules.reasons, 'AI model flagged higher risk'];
  }
  final.confidence = Math.round((rules.confidence + (Number(ai.confidence) || rules.confidence)) / 2);
  return final;
}

module.exports = { assess };
