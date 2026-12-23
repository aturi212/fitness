// Permiso para enviar datos a la IA (tabla `consents`, tipo 'ia').
// Solo se exige con el secret AI_CONSENT_REQUIRED=1: se pone cuando la app ya
// pide el permiso (LEGAL relleno en index.html); antes dejaría a todos sin IA.
export const PERMISO_MSG = 'Para usar la IA necesito tu permiso. Actualiza la app y actívalo en Ajustes › Mis datos y mi cuenta.';

// `sb` va con la sesión del usuario: RLS solo le enseña sus permisos. Si no se
// puede leer, no hay permiso.
export async function faltaPermisoIA(sb: any, userId: string, exigir = Deno.env.get('AI_CONSENT_REQUIRED') === '1') {
  if (!exigir) return false;
  const { data, error } = await sb.from('consents').select('granted')
    .eq('user_id', userId).eq('kind', 'ia').order('id', { ascending: false }).limit(1).maybeSingle();
  if (error) console.error('permiso_ia', error.message);
  return !data?.granted;
}
