// Comprueba que lo que llega lo ha firmado Apple de verdad, y decide qué plan
// deja. Sin base de datos: lo prueba tests/suscripcion.test.mjs.
// Apple firma en JWS (ES256) con su cadena de certificados en la cabecera.

export const APP = 'io.github.aturi212.fitness';
// Productos de App Store Connect. Una vez creados no se pueden renombrar.
export const PRODUCTOS: Record<string, string> = {
  [`${APP}.light`]: 'light', [`${APP}.normal`]: 'normal', [`${APP}.unlimited`]: 'unlimited',
};
// Huella SHA-256 de Apple Root CA - G3 (apple.com/certificateauthority)
export const RAIZ_APPLE = '63343abfb89a6a03ebb57e9b3f5fa7be7c4f5c756f3017b3a8c488c3653e9179';
// Marcas que Apple pone en los certificados de sus recibos, y en ningún otro
const MARCA_HOJA = '1.2.840.113635.100.6.11.1', MARCA_MEDIO = '1.2.840.113635.100.6.2.1';

const bytes = (b64url: string) => Uint8Array.from(atob(b64url.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));
const texto = (b64url: string) => JSON.parse(new TextDecoder().decode(bytes(b64url)));
const hex = (b: ArrayBuffer) => [...new Uint8Array(b)].map((x) => x.toString(16).padStart(2, '0')).join('');

// Devuelve el contenido firmado o lanza. `X509` es X509Certificate de
// @peculiar/x509 (se pasa desde fuera para poder probarlo sin Deno).
export async function leerFirmado(jws: unknown, X509: any, raiz = RAIZ_APPLE): Promise<any> {
  if (typeof jws !== 'string' || jws.length > 50_000) throw new Error('firma: formato');
  const partes = jws.split('.');
  if (partes.length !== 3) throw new Error('firma: formato');
  const cab = texto(partes[0]);
  if (cab.alg !== 'ES256' || !Array.isArray(cab.x5c) || cab.x5c.length !== 3) throw new Error('firma: cabecera');
  const [hoja, medio, top] = cab.x5c.map((c: string) => new X509(c));
  if (hex(await crypto.subtle.digest('SHA-256', top.rawData)) !== raiz) throw new Error('firma: raíz');
  const datos = texto(partes[1]);
  // La cadena tiene que valer el día en que se firmó (los recibos viejos siguen siendo buenos)
  const date = new Date(Number(datos.signedDate) || Date.now());
  const bien = await Promise.all([
    hoja.verify({ publicKey: medio.publicKey, date }), medio.verify({ publicKey: top.publicKey, date }), top.verify({ publicKey: top.publicKey, date }),
  ]);
  if (bien.includes(false)) throw new Error('firma: cadena');
  if (!hoja.getExtension(MARCA_HOJA) || !medio.getExtension(MARCA_MEDIO)) throw new Error('firma: certificado de otro uso');
  const llave = await hoja.publicKey.export({ name: 'ECDSA', namedCurve: 'P-256' }, ['verify']);
  const firma = new TextEncoder().encode(`${partes[0]}.${partes[1]}`);
  if (!(await crypto.subtle.verify({ name: 'ECDSA', hash: 'SHA-256' }, llave, bytes(partes[2]), firma))) throw new Error('firma: no cuadra');
  return datos;
}

export type Fila = { plan: string | null; plan_desde: string | null; plan_hasta: string | null; plan_recibo: string; plan_firmado: string };

// De una compra ya comprobada, lo que hay que guardar en el perfil. null = no
// cambia nada. `antes` es lo que tiene ahora; `gracia`, hasta cuándo deja Apple
// seguir usando el plan mientras reintenta un cobro fallido.
export function planDeCompra(t: any, antes: Partial<Fila> | null, gracia?: number): Fila | null {
  const plan = PRODUCTOS[t?.productId];
  if (t?.bundleId !== APP || !plan || !t.transactionId || !t.expiresDate || !t.purchaseDate || !t.signedDate) return null;
  // Los avisos pueden llegar desordenados: manda la firma más reciente
  if (antes?.plan_firmado && Date.parse(antes.plan_firmado) >= t.signedDate) return null;
  const iso = (n: number) => new Date(n).toISOString();
  const mismo = antes?.plan_recibo === String(t.transactionId);
  const marca = { plan_recibo: String(t.transactionId), plan_firmado: iso(t.signedDate) };
  // Devuelto o cambiado por otro plan: solo quita el plan si es el que tiene puesto
  if (t.revocationDate || t.isUpgraded) return mismo ? { plan: null, plan_desde: null, plan_hasta: null, ...marca } : null;
  const hasta = Math.max(t.expiresDate, Number(gracia) || 0);
  // Un recibo viejo (restaurar compras) no pisa un periodo más nuevo
  if (!mismo && antes?.plan_desde && Date.parse(antes.plan_desde) > t.purchaseDate) return null;
  return { plan, plan_desde: iso(t.purchaseDate), plan_hasta: iso(hasta), ...marca };
}
