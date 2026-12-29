// Las noches y la puntuación de sueño salen del propio index.html.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
const src = html.split('// <sueno>')[1].split('// </sueno>')[0].replace(/^.*\n/, '');
const { nochesDe, puntosSueno, nivelSueno } = new Function(`${src}; return { nochesDe, puntosSueno, nivelSueno };`)();
const t = (dia, h, m = 0) => new Date(2026, 11, dia, h, m).getTime();
const d = (i, f, tipo = 'd') => ({ i, f, t: tipo });

test('una noche va al día en que te levantas y cuenta las interrupciones', () => {
  const n = nochesDe([d(t(27, 23), t(28, 3)), d(t(28, 3), t(28, 3, 20), 'a'), d(t(28, 3, 20), t(28, 7))]);
  assert.deepEqual(Object.keys(n), ['2026-12-28']);
  assert.equal(n['2026-12-28'].h, 7.67);
  assert.equal(n['2026-12-28'].despierto, 20);
  assert.equal(n['2026-12-28'].veces, 1);
});
test('reloj e iPhone a la vez no suman doble, y la siesta no pisa la noche', () => {
  const n = nochesDe([d(t(28, 0), t(28, 8)), d(t(28, 1), t(28, 7)), d(t(28, 16), t(28, 17)), d(t(27, 23), t(28, 9), 'c')]);
  assert.equal(n['2026-12-28'].h, 8);
});
test('sin reloj se usa el rato en la cama, sin interrupciones', () => {
  const n = nochesDe([d(t(28, 0), t(28, 7), 'c')])['2026-12-28'];
  assert.equal(n.h, 7);
  assert.equal(n.despierto, null);
});
test('puntuación: buena noche verde, corta amarilla, muy corta roja', () => {
  const previas = [24, 25, 26, 27].map((x) => ({ inicio: t(x, 23, 30) }));
  const p = (h, desp = 10) => puntosSueno({ h, inicio: t(28, 23, 30), despierto: desp, veces: 1 }, previas);
  assert.equal(p(8), 100);
  assert.equal(nivelSueno(p(7)), 'v');
  assert.equal(nivelSueno(p(5.5)), 'a');
  assert.equal(nivelSueno(p(4)), 'r');
  assert.ok(p(8, 60) < p(8));
});
test('acostarse a otra hora resta, también a los dos lados de medianoche', () => {
  const previas = [[24, 23, 50], [26, 0, 10], [26, 23, 55]].map((x) => ({ inicio: t(...x) }));
  const p = (i) => puntosSueno({ h: 8, inicio: i, despierto: 0, veces: 0 }, previas);
  assert.equal(p(t(28, 0, 5)), 100);
  assert.equal(p(t(28, 4)), 70);
});
test('a mano solo cuentan las horas', () => {
  assert.equal(puntosSueno({ h: 7.5 }), 100);
  assert.equal(nivelSueno(puntosSueno({ h: 5 })), 'r');
});
