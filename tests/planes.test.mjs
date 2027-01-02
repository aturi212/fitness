import test from 'node:test';
import assert from 'node:assert/strict';
import { PLANES, planVigente, ajustado, sinLimite, BOLSA, FILAS } from '../supabase/functions/_shared/planes.ts';

const hoy = Date.parse('2027-02-10T12:00:00Z');
const pago = (o) => ({ plan: 'normal', plan_desde: '2027-02-01T00:00:00Z', plan_hasta: '2027-03-01T00:00:00Z', ...o });

test('gratis: la muestra se cuenta desde siempre', () => {
  for (const p of [null, {}, { plan: 'free' }, { plan: 'inventado' }]) {
    assert.deepEqual(planVigente(p, hoy), { plan: 'free', desde: '1970-01-01T00:00:00.000Z', renueva: null });
  }
  assert.equal(PLANES.free.meals, 10); assert.equal(PLANES.free.coach, 5); assert.equal(PLANES.free.exercise, 0);
});
test('de pago: desde la última renovación', () => {
  const v = planVigente(pago(), hoy);
  assert.equal(v.plan, 'normal'); assert.equal(v.desde, '2027-02-01T00:00:00.000Z'); assert.equal(v.renueva, '2027-03-01T00:00:00.000Z');
});
test('caducado vuelve a gratis, con un día de margen', () => {
  assert.equal(planVigente(pago({ plan_hasta: '2027-02-10T00:00:00Z' }), hoy).plan, 'normal');
  assert.equal(planVigente(pago({ plan_hasta: '2027-02-09T00:00:00Z' }), hoy).plan, 'free');
  assert.equal(planVigente(pago({ plan_hasta: null }), hoy).plan, 'free');
});
test('un ajuste mal escrito no quita el tope', () => {
  assert.deepEqual(ajustado(PLANES.free, { coach: 8, meals: 'x', drafts: -1 }), { ...PLANES.free, coach: 8 });
  assert.equal(sinLimite(PLANES.unlimited.meals), true); assert.equal(sinLimite(PLANES.normal.meals), false);
});
test('cada llamada gasta de una bolsa que existe', () => {
  for (const b of Object.values(BOLSA)) { assert.ok(PLANES.free[b] >= 0); assert.ok(FILAS[b].length); }
});
