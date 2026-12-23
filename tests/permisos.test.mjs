// Permisos: lectura del registro (bloque <permisos> de index.html) y el
// bloqueo de la IA en el servidor. node --test tests/permisos.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const lee = (f) => readFileSync(new URL(f, import.meta.url), 'utf8');
const html = lee('../index.html');
const m = /\/\/ <permisos>[^\n]*\n([\s\S]*?)\/\/ <\/permisos>/.exec(html);
assert.ok(m, 'no encuentro el bloque <permisos> en index.html');
const P = new Function(`${m[1]}; return { permisosVigentes, permisoDado, edadDe };`)();

test('manda la última fila de cada tipo', () => {
  const p = P.permisosVigentes([
    { kind: 'ia', granted: true, version: '1.0' },
    { kind: 'salud', granted: true, version: '1.0' },
    { kind: 'ia', granted: false, version: '1.0' },
  ]);
  assert.equal(P.permisoDado(p, 'ia', '1.0'), false);
  assert.equal(P.permisoDado(p, 'salud', '1.0'), true);
  assert.equal(P.permisoDado(p, 'mejora', '1.0'), false);
});

test('una versión nueva del texto obliga a volver a preguntar', () => {
  const p = P.permisosVigentes([{ kind: 'salud', granted: true, version: '1.0' }]);
  assert.equal(P.permisoDado(p, 'salud', '1.1'), false);
});

test('edad: el día del cumpleaños ya cuenta; el de antes, no', () => {
  const f = (dias) => {
    const d = new Date(); d.setFullYear(d.getFullYear() - 18); d.setDate(d.getDate() + dias);
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  };
  assert.equal(P.edadDe(f(0)), 18);
  assert.equal(P.edadDe(f(1)), 17);
  assert.equal(P.edadDe(null), Infinity);
});

globalThis.Deno = { env: { get: () => undefined } };
const { faltaPermisoIA } = await import('../supabase/functions/_shared/permiso_ia.ts');
const bd = (res) => {
  const q = { select: () => q, eq: () => q, order: () => q, limit: () => q, maybeSingle: async () => res };
  return { from: () => q };
};
test('servidor: solo pasa con permiso; sin fila, retirado o con error, no', async () => {
  assert.equal(await faltaPermisoIA(bd({ data: { granted: true } }), 'u', true), false);
  assert.equal(await faltaPermisoIA(bd({ data: { granted: false } }), 'u', true), true);
  assert.equal(await faltaPermisoIA(bd({ data: null }), 'u', true), true);
  const log = console.error; console.error = () => {};
  assert.equal(await faltaPermisoIA(bd({ data: null, error: { message: 'x' } }), 'u', true), true);
  console.error = log;
});
test('servidor: sin el secret no se exige', async () => {
  assert.equal(await faltaPermisoIA(bd({ data: null }), 'u'), false);
});
