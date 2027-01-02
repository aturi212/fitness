// Lo que llega de Apple Salud al correr y andar (sale del propio index.html).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
const src = html.split('// <salidas>')[1].split('// </salidas>')[0];
const { sinRepetir, laDelPlan, parcialesKm, trazo } = new Function(`${src}; return { sinRepetir, laDelPlan, parcialesKm, trazo };`)();
const s = (id, inicio, min, o = {}) => ({ id, inicio: inicio * 6e4, fin: (inicio + min) * 6e4, seg: min * 60, m: min * 200, fuente: 'Apple Watch', ruta: true, ...o });

test('la misma carrera desde dos apps queda una, la que trae recorrido', () => {
  assert.deepEqual(sinRepetir([s('garmin', 1, 30, { ruta: false, fuente: 'Connect' }), s('reloj', 0, 30), s('otra', 60, 20), s('falsa', 100, 1)]).map((x) => x.id), ['reloj', 'otra']);
});
test('con dos el mismo día cierra el plan la más parecida', () => {
  const a = s('a', 0, 20), b = s('b', 60, 50);   // 4 y 10 km
  assert.equal(laDelPlan([a, b], { km: 5 }).id, 'a');
  assert.equal(laDelPlan([a, b], { min: 45 }).id, 'b');
  assert.equal(laDelPlan([a, b], {}).id, 'b');
  assert.equal(laDelPlan([a], null), null);
});
test('los parciales cuadran con el tiempo total y se ajustan a la distancia de Salud', () => {
  const metros = Array.from({ length: 250 }, (_, i) => [(i + 1) * 6, (i + 1) * 19]);   // 4.750 m medidos en 1.500 s
  const p = parcialesKm(metros, 5000, 1500);
  assert.equal(p.length, 5);
  assert.ok(Math.abs(p.reduce((a, x) => a + x.ritmo * x.km, 0) - 1500) < 1e-6);
  p.forEach((x) => assert.ok(Math.abs(x.ritmo - 300) < 0.5));
  assert.equal(parcialesKm(metros, 5300, 1500).at(-1).km.toFixed(1), '0.3');
  assert.equal(parcialesKm(metros, 5100, 1500).length, 5);
  assert.deepEqual(parcialesKm([], 5000, 1500), []);
});
test('el recorrido cabe en el papel y distingue lento de rápido', () => {
  const pts = Array.from({ length: 200 }, (_, i) => [43.3 + (i < 100 ? i : 100 + (i - 100) * 2) * 2e-5, -2 + i * 1e-5, i * 2]);
  const t = trazo(pts, 350, 260, 12);
  t.puntos.forEach(([x, y]) => assert.ok(x >= 11.9 && x <= 338.1 && y >= 11.9 && y <= t.alto - 11.9));
  assert.ok(t.puntos[20][2] < 0.2 && t.puntos[180][2] > 0.8);
  assert.equal(trazo([[1, 1, 0]], 350, 260, 12), null);
});
test('lo que pide el plan se convierte en pasos para el reloj', () => {
  const { pasosCarrera: f } = new Function(`${src}; return { pasosCarrera };`)();
  assert.deepEqual(f([{ sets: 1, repsTarget: '8 km', notes: 'Suave, a 5:20/km' }]),
    { calentar: null, bloques: [{ veces: 1, correr: { m: 8000 }, pausa: null, ritmo: '5:20' }], soltar: null });
  const s = f([{ sets: 1, repsTarget: '2 km', notes: 'Calentamiento muy suave' }, { sets: 6, repsTarget: '800 m', restSec: 90, notes: 'A 4:35/km, con 400 m de trote' },
    { sets: 1, repsTarget: '10 min', notes: 'Vuelta a la calma' }]);
  assert.deepEqual(s.calentar, { m: 2000 });
  assert.deepEqual(s.bloques, [{ veces: 6, correr: { m: 800 }, pausa: { m: 400 }, ritmo: '4:35' }]);
  assert.deepEqual(s.soltar, { s: 600 });
  assert.deepEqual(f([{ sets: 1, repsTarget: '5 x 3 min a 4:10/km', restSec: 120 }]).bloques, [{ veces: 5, correr: { s: 180 }, pausa: { s: 120 }, ritmo: '4:10' }]);
  assert.deepEqual(f([{ sets: 1, repsTarget: 'Zona 2 · 45 min' }]).bloques[0].correr, { s: 2700 });
  assert.deepEqual(f([{ sets: 1, repsTarget: 'rodaje libre' }]).bloques[0].correr, {});
});
