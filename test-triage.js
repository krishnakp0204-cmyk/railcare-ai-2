// Quick accuracy test: 25 sample cases with the expected risk level.
const t = require('./triage');
const cases = [
  ['Burning urination, fever and abdominal pain','HIGH'],['chest pain spreading to left arm','HIGH'],['difficulty breathing, wheezing','HIGH'],
  ['my father fainted and is not responding','HIGH'],['seizure, fits','HIGH'],['face drooping and slurred speech','HIGH'],
  ['vomiting blood','HIGH'],['swollen lips and throat swelling after eating','HIGH'],['pregnant, labour pain started','HIGH'],
  ['snake bite on leg','HIGH'],['high fever and stiff neck','HIGH'],['stomach pain, fever and vomiting','HIGH'],
  ['fever and chills','MODERATE'],['vomiting and loose motions, dizzy','MODERATE'],['severe headache since morning','MODERATE'],
  ['burning while urinating','MODERATE'],['sprain in ankle after fell down','MODERATE'],['palpitations','MODERATE'],
  ['stomach pain and acidity','MODERATE'],['low sugar, shaking and sweating','MODERATE'],
  ['mild headache','LOW'],['cold and cough','LOW'],['motion sickness','LOW'],['acidity and gas','LOW'],['itching rash from insect bite','LOW'],
];
let ok = 0;
for (const [s, exp] of cases) { const r = t.assess({ symptoms: s, age: 30 }); const pass = r.level === exp; ok += pass; console.log((pass ? 'PASS' : 'FAIL'), exp.padEnd(8), r.level.padEnd(8), s); }
console.log(`\nAccuracy: ${ok}/${cases.length} = ${Math.round(ok / cases.length * 100)}%`);
