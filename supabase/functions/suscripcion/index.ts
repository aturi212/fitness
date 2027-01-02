// ============================================================
// Edge Function "suscripcion": pone el plan que dice Apple. Le escriben dos:
//   · la app, al comprar, renovar o restaurar: { compra: <JWS> } con la sesión;
//   · Apple (App Store Server Notifications V2): { signedPayload: <JWS> }.
// Con verify_jwt = false: Apple no trae sesión. Nadie se pone un plan sin un
// recibo firmado por Apple y hecho para esa cuenta (appAccountToken = su id).
// Las compras de prueba (Sandbox) valen: las usan TestFlight y los revisores
// de Apple, y caducan solas en minutos.
// ============================================================
import { createClient } from 'npm:@supabase/supabase-js@2';
import 'npm:reflect-metadata@0.2';
import { X509Certificate } from 'npm:@peculiar/x509@1.14.3';
import { APP, leerFirmado, planDeCompra } from './apple.ts';

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
const admin = createClient(
  Deno.env.get('SUPABASE_URL')!,
  Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!,
  { auth: { persistSession: false } },
);
const CAMPOS = 'plan, plan_desde, plan_hasta, plan_recibo, plan_firmado';

async function guardar(userId: string, compra: any, gracia?: number) {
  const { data: antes, error } = await admin.from('profiles').select(CAMPOS).eq('user_id', userId).maybeSingle();
  if (error) throw new Error(error.message);
  if (!antes) return null;   // cuenta borrada: no hay a quién ponérselo
  const fila = planDeCompra(compra, antes, gracia);
  if (!fila) return antes;
  const { error: e2 } = await admin.from('profiles').update(fila).eq('user_id', userId);
  if (e2) throw new Error(e2.message);
  return fila;
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
  const json = (body: unknown, status = 200) =>
    new Response(JSON.stringify(body), { status, headers: { ...CORS, 'Content-Type': 'application/json' } });
  if (req.method !== 'POST') return json({ error: 'Método no permitido' }, 405);
  const body = await req.json().catch(() => null);
  if (!body) return json({ error: 'Sin datos' }, 400);

  // ---- Aviso de Apple ----
  if (body.signedPayload) {
    let aviso: any, compra: any, renovacion: any;
    try {
      aviso = await leerFirmado(body.signedPayload, X509Certificate);
      if (aviso.data?.signedTransactionInfo) compra = await leerFirmado(aviso.data.signedTransactionInfo, X509Certificate);
      if (aviso.data?.signedRenewalInfo) renovacion = await leerFirmado(aviso.data.signedRenewalInfo, X509Certificate);
    } catch (e) {
      console.error('aviso rechazado', (e as Error).message);
      return json({ error: 'Firma no válida' }, 400);
    }
    try {
      // Sin compra es un aviso de prueba; de otra app o sin cuenta, nada que hacer
      if (compra?.bundleId === APP && compra.appAccountToken) {
        await guardar(String(compra.appAccountToken).toLowerCase(), compra, renovacion?.gracePeriodExpiresDate);
      }
      return json({ ok: true });
    } catch (e) {
      console.error('aviso', aviso.notificationType, (e as Error).message);
      return json({ error: 'Reinténtalo' }, 500);   // Apple lo vuelve a mandar
    }
  }

  // ---- La app ----
  const token = (req.headers.get('Authorization') ?? '').replace(/^Bearer\s+/i, '');
  const { data: { user } } = token ? await admin.auth.getUser(token) : { data: { user: null } };
  if (!user) return json({ error: 'No autenticado' }, 401);
  let compra: any;
  try { compra = await leerFirmado(body.compra, X509Certificate); } catch (e) {
    console.error('compra rechazada', (e as Error).message);
    return json({ error: 'No he podido comprobar la compra con Apple.' }, 400);
  }
  if (compra.bundleId !== APP) return json({ error: 'No he podido comprobar la compra con Apple.' }, 400);
  if (String(compra.appAccountToken ?? '').toLowerCase() !== user.id) {
    return json({ error: 'Esta suscripción se compró con otra cuenta de ONIX.', otra: true }, 409);
  }
  try {
    const p = await guardar(user.id, compra);
    return json({ plan: p?.plan ?? null, hasta: p?.plan_hasta ?? null });
  } catch (e) {
    console.error('compra', (e as Error).message);
    return json({ error: 'No se ha podido guardar. Inténtalo otra vez.' }, 500);
  }
});
