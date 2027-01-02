// Rutinas hechas a mano (bloque <rutina-a-mano> de index.html).
// node --test tests/rutina_a_mano.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
const m = /\/\/ <rutina-a-mano>[^\n]*\n([\s\S]*?)\/\/ <\/rutina-a-mano>/.exec(html);
assert.ok(m, 'no encuentro el bloque <rutina-a-mano> en index.html');
const { rutPonReps, rutVerReps, rutId, rutSemana } = new Function(`${m[1]}; return { rutPonReps, rutVerReps, rutId, rutSemana };`)();

test('cambiar las reps respeta el calentamiento que puso el Coach', () => {
  assert.equal(rutVerReps('cal 12 · trab 6-10'), '6-10');
  assert.equal(rutPonReps('cal 12 · trab 6-10', '8-12'), 'cal 12 · trab 8-12');
  assert.equal(rutPonReps('8-10', '5'), '5');
  assert.equal(rutPonReps('', '30 min'), '30 min');
});
test('el identificador sale limpio del nombre', () => {
  assert.equal(rutId('Empuje & tríceps', 'ab1'), 'empuje-triceps-ab1');
  assert.equal(rutId('💪', 'ab1'), 'rutina-ab1');
});
test('la semana solo cambia en los días de esta rutina', () => {
  const s = { 1: 'a', 2: 'b', 3: 'a', 4: 'rest' };
  assert.deepEqual(rutSemana(s, 'a', [1, 5]), { 1: 'a', 2: 'b', 3: 'rest', 4: 'rest', 5: 'a' });
  assert.deepEqual(rutSemana(s, 'a', []), { 1: 'rest', 2: 'b', 3: 'rest', 4: 'rest' });
  assert.deepEqual(rutSemana(null, 'a', [0]), { 0: 'a' });
});
