// Tests de «Descargar mis datos» (bloque <export-datos> de index.html).
// node --test tests/export_datos.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
const m = /\/\/ <export-datos>[^\n]*\n([\s\S]*?)\/\/ <\/export-datos>/.exec(html);
assert.ok(m, 'no encuentro el bloque <export-datos> en index.html');
const X = new Function(`${m[1]}; return { EXP_TABLAS, expDatos };`)();

// Cliente de mentira: como PostgREST, nunca da más de 1000 filas por respuesta
const cliente = (bd, falla) => ({
  from: (t) => {
    const q = {
      select: () => q,
      order: () => q,
      range: async (a, b) => (t === falla
        ? { data: null, error: { message: 'sin red' } }
        : { data: (bd[t] || []).slice(a, Math.min(b + 1, a + 1000)), error: null }),
    };
    return q;
  },
});
const user = { id: 'u1', email: 'a@b.c', created_at: '2026-01-01', user_metadata: { display_name: 'A' } };

test('pagina: salen las 2500 series, sin repetir', async () => {
  const workout_sets = Array.from({ length: 2500 }, (_, i) => ({ id: i, exercise_id: 'squat' }));
  const r = await X.expDatos(cliente({ workout_sets }), user, {});
  assert.equal(new Set(r.datos.workout_sets.map((s) => s.id)).size, 2500);
  assert.equal(r.datos.workout_sets.length, 2500);
});

test('del catálogo solo van los ejercicios usados o creados por el usuario', async () => {
  const r = await X.expDatos(cliente({
    workout_sets: [{ id: 1, exercise_id: 'squat' }],
    exercises: [{ id: 'squat' }, { id: 'mio', created_by: 'u1' }, { id: 'ajeno', created_by: 'u2' }],
  }), user, {});
  assert.deepEqual(r.datos.exercises.map((e) => e.id), ['squat', 'mio']);
});

test('si falla una tabla, falla la exportación: nunca un archivo a medias', async () => {
  await assert.rejects(X.expDatos(cliente({}, 'meals'), user, {}), /meals: sin red/);
});

test('lleva la cuenta y lo que sigue sin subir', async () => {
  const r = await X.expDatos(cliente({}), user, { cola: [1] });
  assert.equal(r.cuenta.email, 'a@b.c');
  assert.deepEqual(r.sin_subir, { cola: [1] });
  assert.deepEqual(Object.keys(r.datos).sort(), [...Object.keys(X.EXP_TABLAS), 'exercises'].sort());
});
