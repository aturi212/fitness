// ============================================================
// Control del uso de la IA: topes por usuario y registro del usage.
// Lo usan `chat` y `nutrition`. Escribe y cuenta con el SERVICE ROLE
// (la tabla ai_usage no deja insertar a los usuarios).
// ============================================================
import { createClient } from 'npm:@supabase/supabase-js@2';
import { ajustado, BOLSA, FILAS, PLANES, planVigente, sinLimite, type Limites } from './planes.ts';

// ---------- Topes ----------
// Lo que lleva cada plan está en planes.ts; aquí, los topes técnicos contra
// abuso. Con el secret AI_LIMITS se cambian sin desplegar, solo los que se
// pongan: {"globalPerDay":5000,"planes":{"free":{"coach":8}}}
let ajustes: Record<string, any> = {};
try { ajustes = JSON.parse(Deno.env.get('AI_LIMITS') || '{}') ?? {}; } catch { console.error('AI_LIMITS no es JSON válido: valen los topes del código'); }
export const LIMITS = ajustado({
  perMinute: 15,       // peticiones de IA por usuario y minuto
  coachPerDay: 40,     // mensajes al Coach por usuario y día
  exercisePerDay: 30,  // «Cómo se hace» que haya que buscar (lo recordado no cuenta)
  draftsPerDay: 60,    // análisis de comida por usuario y día
  globalPerDay: 2000,  // llamadas a la API por día entre TODOS (cortafuegos)
}, ajustes);
const limitesDe = (plan: string): Limites => ajustado(PLANES[plan], ajustes.planes?.[plan]);

// Usuarios sin topes: sus ids, separados por comas, en el secret
// AI_EXEMPT_USERS (el repo es público). Sin el secret no hay ningún exento.
// Sus llamadas se registran y cuentan en el global igual.
export const EXEMPT_USERS = new Set(
  (Deno.env.get('AI_EXEMPT_USERS') ?? '').split(',').map((id) => id.trim()).filter(Boolean),
);

// El texto solo lo ven las versiones viejas de la app (sin la ventana del
// tope): las nuevas pintan su modal a partir de `reason` y `feature`.
export const LIMIT_MSG = 'Has llegado al límite de hoy, mañana seguimos 💪';
export const PLAN_MSG = 'Has usado toda la IA de tu plan. Lo que apuntas a mano sigue igual.';
export const RATE_MSG = 'Vas muy rápido: espera un minuto y seguimos 💪';

export type Fn = 'chat' | 'nutrition';
// draft = análisis de comida con IA que aún no se ha guardado (no gasta cupo);
// meal  = marca sin tokens al GUARDAR una comida analizada (gasta cupo).
export type Kind = 'coach' | 'coach_round' | 'photo' | 'text' | 'nutritionist' | 'coach_search' | 'draft' | 'meal' | 'exercise';
// plan = se acabó lo de su plan (renueva: cuándo vuelve; null = la muestra
// gratis, no vuelve) · day = tope técnico del día · minute = demasiadas seguidas
export type Tope = { reason: 'plan' | 'day' | 'minute'; feature: Kind; msg: string; limit?: number; plan?: string; renueva?: string | null };
// Cupo de comidas con IA (null = sin cupo: exento, sin límite o no se pudo contar)
export type Cupo = { plan: string; limit: number; used: number; left: number; renueva: string | null };

// Lo que se le manda a la app, que con esto pinta la ventana
export const avisoTope = (t: Tope) => ({ reason: t.reason, feature: t.feature, max: t.limit ?? null, plan: t.plan ?? null, renueva: t.renueva ?? null });

const admin = createClient(
  Deno.env.get('SUPABASE_URL')!,
  Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!,
  { auth: { persistSession: false } },
);

const perfilDe = async (userId: string) =>
  planVigente((await admin.from('profiles').select('*').eq('user_id', userId).maybeSingle()).data);

async function gastado(userId: string, bolsa: keyof Limites, desde: string): Promise<number> {
  const { count, error } = await admin.from('ai_usage').select('id', { count: 'exact', head: true })
    .eq('user_id', userId).in('kind', FILAS[bolsa]).gte('created_at', desde);
  if (error) throw new Error(error.message);
  return count ?? 0;
}

export async function mealQuota(userId: string): Promise<Cupo | null> {
  if (EXEMPT_USERS.has(userId)) return null;
  try {
    const { plan, desde, renueva } = await perfilDe(userId);
    const limit = limitesDe(plan).meals;
    if (sinLimite(limit)) return null;
    const used = await gastado(userId, 'meals', desde);
    return { plan, limit, used, left: Math.max(0, limit - used), renueva };
  } catch (e) {
    console.error('mealQuota', (e as Error).message);
    return null;
  }
}

// null = puede seguir; si no, el tope que ha saltado.
// Si falla el conteo no se bloquea a nadie: mejor gastar de más que romper la app.
export async function checkLimits(userId: string, kind: Kind): Promise<Tope | null> {
  if (EXEMPT_USERS.has(userId)) return null;
  const { data, error } = await admin.rpc('ai_usage_counts', { p_user: userId });
  if (error || !data) {
    console.error('ai_usage_counts', error?.message);
    return null;
  }
  const c = data as Record<string, number>;
  const dia: Tope = { reason: 'day', feature: kind, msg: LIMIT_MSG };
  if (c.global >= LIMITS.globalPerDay) return dia;
  if (c.minute >= LIMITS.perMinute) return { reason: 'minute', feature: kind, msg: RATE_MSG };
  if ((kind === 'coach' || kind === 'nutritionist') && c.coach + (c.nutritionist ?? 0) >= LIMITS.coachPerDay) return dia;
  if (kind === 'exercise' && (c.exercise ?? 0) >= LIMITS.exercisePerDay) return dia;
  if (kind === 'draft' && (c.draft ?? 0) >= LIMITS.draftsPerDay) return dia;
  const bolsa = BOLSA[kind];
  if (!bolsa) return null;
  try {
    const { plan, desde, renueva } = await perfilDe(userId);
    const lim = limitesDe(plan);
    const lleno = async (b: keyof Limites) => !sinLimite(lim[b]) && (lim[b] === 0 || await gastado(userId, b, desde) >= lim[b]);
    if (await lleno(bolsa) || (kind === 'draft' && await lleno('drafts'))) {
      return { reason: 'plan', feature: kind, msg: PLAN_MSG, limit: lim[bolsa], plan, renueva };
    }
  } catch (e) {
    console.error('checkLimits', (e as Error).message);
  }
  return null;
}

// Guarda el usage que devuelve Anthropic, con el modelo que lo gastó (para
// comparar costes por modelo). Nunca lanza: registrar no puede romper una
// respuesta.
export async function logUsage(userId: string, fn: Fn, kind: Kind, usage: any, model: string) {
  try {
    const n = (v: unknown) => Math.max(0, Math.round(Number(v) || 0));
    const { error } = await admin.from('ai_usage').insert({
      user_id: userId, fn, kind, model,
      input_tokens: n(usage?.input_tokens),
      output_tokens: n(usage?.output_tokens),
      cache_read_tokens: n(usage?.cache_read_input_tokens),
      cache_creation_tokens: n(usage?.cache_creation_input_tokens),
    });
    if (error) console.error('ai_usage insert', error.message);
  } catch (e) {
    console.error('ai_usage insert', (e as Error).message);
  }
}

// Búsquedas web del Coach (server tool web_search). Se cobran aparte de los
// tokens (10 $ por 1.000 búsquedas): una fila 'coach_search' por ronda con el
// número de búsquedas en web_searches. No cuenta para los topes.
export async function logSearches(userId: string, n: number, model: string) {
  try {
    const { error } = await admin.from('ai_usage').insert({
      user_id: userId, fn: 'chat', kind: 'coach_search', model, web_searches: Math.max(0, Math.round(n)),
    });
    if (error) console.error('ai_usage search insert', error.message);
  } catch (e) {
    console.error('ai_usage search insert', (e as Error).message);
  }
}
