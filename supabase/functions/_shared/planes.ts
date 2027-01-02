// Cuánta IA lleva cada plan y quién se ha pasado. Sin red ni base de datos:
// lo prueba tests/planes.test.mjs. Decidido por el dueño el 2-ene-2027
// (precios, costes y reglas: suscripcion_numeros.md, en los archivos del proyecto).
//
// free: una muestra, una sola vez. De pago: al mes, de renovación a renovación.
// meals   = comidas analizadas que se guardan · coach = mensajes al Coach
// exercise = «Cómo se hace» que haya que buscar (lo recordado no gasta)
// drafts  = análisis sin guardar: cortafuegos, no se anuncia
export type Limites = { meals: number; coach: number; exercise: number; drafts: number };
const SIN = 1_000_000;
export const PLANES: Record<string, Limites> = {
  free: { meals: 10, coach: 5, exercise: 0, drafts: 30 },
  light: { meals: 60, coach: 15, exercise: 30, drafts: 180 },
  normal: { meals: 120, coach: 60, exercise: 60, drafts: 360 },
  unlimited: { meals: SIN, coach: SIN, exercise: 200, drafts: SIN },
};
export const sinLimite = (n: number) => n >= SIN;

// Un número que falte o esté mal no quita el tope: se queda el del código
export const ajustado = <T extends Record<string, number>>(base: T, con: any): T =>
  Object.fromEntries(Object.entries(base).map(([k, v]) => [k, Number.isFinite(con?.[k]) && con[k] >= 0 ? con[k] : v])) as T;

const DIA = 86_400_000;
// Plan que vale ahora y desde cuándo se cuenta. Un plan caducado (con un día de
// margen por si Apple avisa tarde de la renovación) o a medias vuelve a Gratis.
export function planVigente(perfil: any, ahora = Date.now()): { plan: string; desde: string; renueva: string | null } {
  const p = perfil?.plan;
  const desde = Date.parse(perfil?.plan_desde ?? ''), hasta = Date.parse(perfil?.plan_hasta ?? '');
  if (p && p !== 'free' && PLANES[p] && desde && hasta && hasta + DIA > ahora) {
    return { plan: p, desde: new Date(desde).toISOString(), renueva: new Date(hasta).toISOString() };
  }
  return { plan: 'free', desde: new Date(0).toISOString(), renueva: null };
}

// Qué bolsa gasta cada tipo de llamada, y qué filas de ai_usage la llenan
export const BOLSA: Record<string, keyof Limites> = {
  coach: 'coach', nutritionist: 'coach', exercise: 'exercise', photo: 'meals', text: 'meals', draft: 'meals',
};
export const FILAS: Record<keyof Limites, string[]> = {
  coach: ['coach', 'nutritionist'], exercise: ['exercise'], meals: ['photo', 'text', 'meal'], drafts: ['draft'],
};
