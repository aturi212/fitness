// Semana propuesta sin IA (bloque <plan-sin-ia> de index.html).
// node --test tests/plan_sin_ia.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
const m = /\/\/ <plan-sin-ia>[^\n]*\n([\s\S]*?)\/\/ <\/plan-sin-ia>/.exec(html);
assert.ok(m, 'no encuentro el bloque <plan-sin-ia> en index.html');
const proponer = new Function(`${m[1]}; return proponerSemana;`)();
const entrenos = (s) => [1, 2, 3, 4, 5, 6, 0].map((d) => s[d]).filter((x) => x !== 'rest');

test('salen los días pedidos y siempre queda uno de descanso', () => {
  for (let n = 1; n <= 7; n++) {
    const s = proponer({ equipment: ['gimnasio'], training_days: n });
    assert.equal(Object.keys(s).length, 7);
    assert.equal(entrenos(s).length, Math.min(n, 6));
  }
});
test('el sitio y el nivel deciden los entrenos', () => {
  assert.deepEqual(entrenos(proponer({ equipment: ['gimnasio', 'casa'], experience: 'novato', training_days: 3 })), ['full-body-a', 'full-body-b', 'full-body-a']);
  assert.deepEqual(entrenos(proponer({ equipment: ['gimnasio'], experience: 'avanzado', training_days: 5 })), ['torso', 'pierna', 'cardio', 'torso', 'pierna']);
  assert.deepEqual(entrenos(proponer({ equipment: ['casa'], training_days: 2 })), ['casa', 'body']);
  assert.deepEqual(entrenos(proponer({ equipment: ['exterior'], training_days: 2 })), ['body', 'cardio']);
});
test('ficha vacía: tres días sin material', () => {
  assert.deepEqual(entrenos(proponer(null)), ['body', 'cardio', 'body']);
});
