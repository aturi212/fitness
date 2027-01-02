// Apple exige que, al borrar la cuenta, se le retire el permiso de «Iniciar
// sesión con Apple». La app pide un código nuevo justo antes de borrar; aquí se
// canjea por el token y se revoca. Prueba: tests/delete_account.test.mjs.
const APP = 'io.github.aturi212.fitness';
const b64 = (b: Uint8Array) => btoa(String.fromCharCode(...b)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=/g, '');
const txt = (s: string) => new TextEncoder().encode(s);

export type LlaveApple = { team: string; kid: string; p8: string };

// La «contraseña» que pide Apple: un JWT firmado con nuestra llave
export async function secretoApple({ team, kid, p8 }: LlaveApple, ahora = Date.now()) {
  const der = Uint8Array.from(atob(p8.replace(/-----[^-]+-----|\\n|\s/g, '')), (c) => c.charCodeAt(0));
  const llave = await crypto.subtle.importKey('pkcs8', der, { name: 'ECDSA', namedCurve: 'P-256' }, false, ['sign']);
  const iat = Math.floor(ahora / 1000);
  const cuerpo = [{ alg: 'ES256', kid }, { iss: team, iat, exp: iat + 300, aud: 'https://appleid.apple.com', sub: APP }]
    .map((o) => b64(txt(JSON.stringify(o)))).join('.');
  const firma = await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, llave, txt(cuerpo));
  return `${cuerpo}.${b64(new Uint8Array(firma))}`;
}

export async function retirarApple(codigo: string, llave: LlaveApple, pedir: typeof fetch = fetch) {
  const client_secret = await secretoApple(llave);
  const post = (ruta: string, campos: Record<string, string>) => pedir(`https://appleid.apple.com/auth/${ruta}`, {
    method: 'POST', body: new URLSearchParams({ client_id: APP, client_secret, ...campos }), signal: AbortSignal.timeout(8000),
  });
  const r = await post('token', { code: codigo, grant_type: 'authorization_code' });
  const t = await r.json().catch(() => ({}));
  if (!r.ok || !t.refresh_token) throw new Error(`apple token: ${t.error ?? r.status}`);
  const fin = await post('revoke', { token: t.refresh_token, token_type_hint: 'refresh_token' });
  if (!fin.ok) throw new Error(`apple revoke: ${fin.status}`);
}
