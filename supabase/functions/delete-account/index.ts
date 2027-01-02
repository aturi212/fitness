// ============================================================
// Edge Function "delete-account": borra la cuenta de quien llama, sin vuelta
// atrás. La usan la app (Ajustes → Mis datos) y la web pública
// borrar-cuenta.html (Google Play pide las dos vías).
// Se despliega con verify_jwt = false, como las demás: valida ella el JWT con
// getUser (401 si no hay sesión). Solo borra al usuario del token; el cuerpo
// nunca dice a quién.
// ============================================================
import { createClient } from 'npm:@supabase/supabase-js@2';
import { borrarCuenta } from './borrar.ts';
import { retirarApple } from './apple.ts';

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

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
  const json = (body: unknown, status = 200) =>
    new Response(JSON.stringify(body), { status, headers: { ...CORS, 'Content-Type': 'application/json' } });
  if (req.method !== 'POST') return json({ error: 'Método no permitido' }, 405);

  try {
    const token = (req.headers.get('Authorization') ?? '').replace(/^Bearer\s+/i, '');
    if (!token) return json({ error: 'No autenticado' }, 401);
    const { data: { user } } = await admin.auth.getUser(token);
    if (!user) return json({ error: 'No autenticado' }, 401);

    const body = await req.json().catch(() => ({}));
    if (body?.confirm !== 'BORRAR') return json({ error: 'Falta la confirmación' }, 400);

    // El código lo manda la app si la cuenta entra con Apple, y caduca en cinco
    // minutos. Si Apple falla, la cuenta se borra igual: se apunta en el log.
    if (typeof body.apple === 'string' && body.apple) {
      const [team, kid, p8] = ['APPLE_TEAM_ID', 'APPLE_SIGNIN_KEY_ID', 'APPLE_SIGNIN_P8'].map((n) => Deno.env.get(n) ?? '');
      await retirarApple(body.apple, { team, kid, p8 }).catch((e) => console.error('delete-account', e.message));
    }
    await borrarCuenta(admin, user.id);
    return json({ ok: true });
  } catch (e) {
    console.error('delete-account', (e as Error).message);
    return json({ error: 'No se ha podido borrar la cuenta. Inténtalo otra vez.' }, 500);
  }
});
