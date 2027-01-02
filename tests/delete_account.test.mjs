// Tests del borrado de cuenta (supabase/functions/delete-account/borrar.ts).
// node --test tests/delete_account.test.mjs   (Node 22.18 o superior)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { borrarCuenta } from '../supabase/functions/delete-account/borrar.ts';

// Supabase de mentira que apunta en `pasos` el orden de lo que se borra
function falso({ fotos = [], propios = [], conNotas = [], enUso = [], fallaFotos, fallaUsuario } = {}) {
  const pasos = [];
  let quedan = [...fotos];
  return {
    pasos,
    storage: { from: () => ({
      list: async (_c, { limit }) => ({ data: quedan.slice(0, limit).map((name) => ({ name })), error: null }),
      remove: async (rutas) => {
        if (fallaFotos) return { data: null, error: { message: 'storage caído' } };
        quedan = quedan.filter((n) => !rutas.includes(`u1/${n}`));
        pasos.push(`fotos:${rutas.length}`);
        return { data: rutas, error: null };
      },
    }) },
    auth: { admin: { deleteUser: async (id) => {
      if (fallaUsuario) return { error: { message: 'auth caído' } };
      pasos.push(`usuario:${id}`);
      return { error: null };
    } } },
    from: (tabla) => ({
      select: (_c, op) => ({ eq: async (_k, v) => (op?.head
        ? { count: tabla === 'exercise_notes' && conNotas.includes(v) ? 1 : 0, error: null }
        : { data: propios.map((id) => ({ id })), error: null }) }),
      delete: () => ({ eq: async (_k, id) => {
        if (enUso.includes(id)) return { error: { code: '23503', message: 'fk' } };
        pasos.push(`ejercicio:${id}`);
        return { error: null };
      } }),
    }),
  };
}

test('borra todas las fotos (también si pasan de 100) antes que el usuario', async () => {
  const f = falso({ fotos: Array.from({ length: 150 }, (_, i) => `${i}.jpg`) });
  await borrarCuenta(f, 'u1');
  assert.deepEqual(f.pasos, ['fotos:100', 'fotos:50', 'usuario:u1']);
});

test('si fallan las fotos, la cuenta no se toca', async () => {
  const f = falso({ fotos: ['a.jpg'], fallaFotos: true });
  await assert.rejects(borrarCuenta(f, 'u1'), /fotos/);
  assert.deepEqual(f.pasos, []);
});

test('si falla el usuario, no se borran sus ejercicios y se avisa', async () => {
  const f = falso({ propios: ['mio'], fallaUsuario: true });
  await assert.rejects(borrarCuenta(f, 'u1'), /usuario/);
  assert.deepEqual(f.pasos, []);
});

test('de sus ejercicios solo caen los que no usa nadie más', async () => {
  const f = falso({ propios: ['mio', 'con-nota-ajena', 'en-rutina-ajena'], conNotas: ['con-nota-ajena'], enUso: ['en-rutina-ajena'] });
  await borrarCuenta(f, 'u1');
  assert.deepEqual(f.pasos, ['usuario:u1', 'ejercicio:mio']);
});

test('con Apple: canjea el código, retira el permiso y firma como pide', async () => {
  const { retirarApple } = await import('../supabase/functions/delete-account/apple.ts');
  const { privateKey, publicKey } = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify']);
  const p8 = `-----BEGIN PRIVATE KEY-----\n${Buffer.from(await crypto.subtle.exportKey('pkcs8', privateKey)).toString('base64')}\n-----END PRIVATE KEY-----`;
  const pedidos = [];
  const pedir = async (url, { body }) => { pedidos.push([url.split('/').pop(), Object.fromEntries(body)]); return Response.json({ refresh_token: 'rt' }); };
  await retirarApple('codigo', { team: 'T', kid: 'K', p8 }, pedir);
  assert.deepEqual(pedidos.map((p) => p[0]), ['token', 'revoke']);
  assert.equal(pedidos[0][1].code, 'codigo');
  assert.equal(pedidos[1][1].token, 'rt');
  const [c, d, f] = pedidos[1][1].client_secret.split('.');
  assert.deepEqual(JSON.parse(Buffer.from(c, 'base64url')), { alg: 'ES256', kid: 'K' });
  assert.equal(JSON.parse(Buffer.from(d, 'base64url')).iss, 'T');
  assert.ok(await crypto.subtle.verify({ name: 'ECDSA', hash: 'SHA-256' }, publicKey, Buffer.from(f, 'base64url'), Buffer.from(`${c}.${d}`)));
  await assert.rejects(retirarApple('malo', { team: 'T', kid: 'K', p8 }, async () => Response.json({ error: 'invalid_grant' }, { status: 400 })), /invalid_grant/);
});
