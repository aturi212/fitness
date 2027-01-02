// Recibos de Apple (supabase/functions/suscripcion/apple.ts).
// Las firmas se prueban con una cadena inventada; necesita @peculiar/x509:
//   X509=/ruta/a/node_modules node --test tests/suscripcion.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { APP, leerFirmado, planDeCompra } from '../supabase/functions/suscripcion/apple.ts';

const D = (s) => Date.parse(s);
const compra = (o = {}) => ({
  bundleId: APP, productId: `${APP}.normal`, transactionId: '10', purchaseDate: D('2027-02-01'), expiresDate: D('2027-03-01'), signedDate: D('2027-02-01T00:01:00Z'), ...o,
});

test('comprar pone el plan y su mes', () => {
  const f = planDeCompra(compra(), {});
  assert.equal(f.plan, 'normal'); assert.equal(f.plan_desde, '2027-02-01T00:00:00.000Z'); assert.equal(f.plan_hasta, '2027-03-01T00:00:00.000Z');
});
test('de otra app, otro producto o a medias: nada', () => {
  for (const o of [{ bundleId: 'otra' }, { productId: 'x' }, { expiresDate: undefined }]) assert.equal(planDeCompra(compra(o), {}), null);
  assert.equal(planDeCompra(undefined, {}), null);
});
test('renovar, subir de plan y un recibo viejo', () => {
  const uno = planDeCompra(compra(), {});
  const dos = planDeCompra(compra({ transactionId: '11', purchaseDate: D('2027-03-01'), expiresDate: D('2027-04-01'), signedDate: D('2027-03-01T00:01:00Z') }), uno);
  assert.equal(dos.plan_desde, '2027-03-01T00:00:00.000Z');
  assert.equal(planDeCompra(compra(), dos), null, 'un aviso atrasado no pisa');
  assert.equal(planDeCompra(compra({ signedDate: D('2027-03-05') }), dos), null, 'un recibo viejo firmado de nuevo tampoco');
  const sube = planDeCompra(compra({ productId: `${APP}.unlimited`, transactionId: '12', purchaseDate: D('2027-03-10'), expiresDate: D('2027-04-10'), signedDate: D('2027-03-10') }), dos);
  assert.equal(sube.plan, 'unlimited');
  assert.equal(planDeCompra(compra({ transactionId: '11', isUpgraded: true, signedDate: D('2027-03-11') }), sube), null, 'el plan sustituido no quita el nuevo');
});
test('devolución: quita el plan solo si es el que tiene', () => {
  const f = planDeCompra(compra(), {});
  assert.equal(planDeCompra(compra({ revocationDate: 1, signedDate: D('2027-02-05') }), f).plan, null);
  assert.equal(planDeCompra(compra({ transactionId: '9', revocationDate: 1, signedDate: D('2027-02-05') }), f), null);
});
test('cobro fallido: sigue hasta el fin de la prórroga de Apple', () => {
  const f = planDeCompra(compra(), {});
  assert.equal(planDeCompra(compra({ signedDate: D('2027-03-01') }), f, D('2027-03-07')).plan_hasta, '2027-03-07T00:00:00.000Z');
});

const dir = process.env.X509;
test('firmas: solo vale la cadena de Apple', { skip: !dir && 'falta X509' }, async () => {
  const req = createRequire(`${dir}/`); req('reflect-metadata'); const x = req('@peculiar/x509');
  x.cryptoProvider.set(crypto);
  const alg = { name: 'ECDSA', namedCurve: 'P-256', hash: 'SHA-256' };
  const par = () => crypto.subtle.generateKey(alg, true, ['sign', 'verify']);
  const fechas = { notBefore: new Date('2026-01-01'), notAfter: new Date('2028-01-01') };
  const marca = (oid) => new x.Extension(oid, false, new Uint8Array([5, 0]));
  const kr = await par(), km = await par(), kh = await par();
  const raiz = await x.X509CertificateGenerator.createSelfSigned({ name: 'CN=Raiz', keys: kr, signingAlgorithm: alg, ...fechas });
  const hacer = (subject, issuer, k, firma, oid) => x.X509CertificateGenerator.create({ subject, issuer, publicKey: k.publicKey, signingKey: firma.privateKey, signingAlgorithm: alg, ...fechas, extensions: oid ? [marca(oid)] : [] });
  const medio = await hacer('CN=Medio', 'CN=Raiz', km, kr, '1.2.840.113635.100.6.2.1');
  const hoja = await hacer('CN=Hoja', 'CN=Medio', kh, km, '1.2.840.113635.100.6.11.1');
  const sinMarca = await hacer('CN=Hoja', 'CN=Medio', kh, km);
  const suelta = await hacer('CN=Hoja', 'CN=Medio', kh, kh, '1.2.840.113635.100.6.11.1');
  const b = (v) => Buffer.from(v).toString('base64url');
  const firmar = async (datos, cadena, k = kh, alg2 = 'ES256') => {
    const cuerpo = `${b(JSON.stringify({ alg: alg2, x5c: cadena.map((c) => Buffer.from(c.rawData).toString('base64')) }))}.${b(JSON.stringify(datos))}`;
    return `${cuerpo}.${b(new Uint8Array(await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, k.privateKey, Buffer.from(cuerpo))))}`;
  };
  const huella = Buffer.from(await crypto.subtle.digest('SHA-256', raiz.rawData)).toString('hex');
  const leer = (j) => leerFirmado(j, x.X509Certificate, huella);
  const d = compra(), buena = [hoja, medio, raiz];
  const jws = await firmar(d, buena);
  assert.deepEqual(await leer(jws), d);
  await assert.rejects(leerFirmado(jws, x.X509Certificate), /raíz/, 'con la raíz de Apple, la inventada no vale');
  await assert.rejects(leer(await firmar(d, [sinMarca, medio, raiz])), /otro uso/);
  await assert.rejects(leer(await firmar(d, [suelta, medio, raiz])), /cadena/);
  await assert.rejects(leer(await firmar(d, buena, km)), /no cuadra/);
  await assert.rejects(leer(await firmar(d, buena, kh, 'none')), /cabecera/);
  await assert.rejects(leer(await firmar({ ...d, signedDate: D('2029-01-01') }, buena)), /cadena/);
  const [h, , s] = jws.split('.');
  await assert.rejects(leer(`${h}.${b(JSON.stringify({ ...d, productId: `${APP}.unlimited` }))}.${s}`), /no cuadra/);
  for (const malo of [null, '', 'a.b', 'a.b.c']) await assert.rejects(leer(malo));
});
