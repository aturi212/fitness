// Solo en la prueba del simulador (DIAGNOSTICO=1): nunca va en la app real.
import { Directory, Encoding, Filesystem } from '@capacitor/filesystem';

console.log('diagnostico: arranca');
const errores = [];
window.addEventListener('error', (e) => errores.push(e.message));
window.addEventListener('unhandledrejection', (e) => errores.push(String(e.reason?.message || e.reason)));

const mirar = async () => ({
  seguro: isSecureContext,
  uuid: typeof crypto.randomUUID,
  nativo: !!window.Capacitor?.isNativePlatform?.(),
  supabase: !!window.__sb,
  descanso: typeof window.nativoDescanso,
  letra: (await document.fonts.load("16px 'Archivo Voz'")).length > 0,
  ventana: [innerWidth, innerHeight],
  arriba: getComputedStyle(document.documentElement).getPropertyValue('--nav-pb'),
  // 401 vale: ha llegado a Supabase, que rechaza la clave de mentira
  red: await fetch('https://rffzgrpoffosqfkqutqq.supabase.co/auth/v1/health',
    { headers: { apikey: 'prueba' }, signal: AbortSignal.timeout(15000) }).then((r) => r.status, String),
});
setTimeout(async () => {
  const tope = new Promise((r) => setTimeout(() => r({ fallo: 'tarda más de 25 s' }), 25000));
  const datos = await Promise.race([mirar().catch((e) => ({ fallo: String(e) })), tope]);
  await Filesystem.writeFile({ path: 'diagnostico.json', data: JSON.stringify({ ...datos, errores }),
    directory: Directory.Documents, encoding: Encoding.UTF8 })
    .then(() => console.log('diagnostico: escrito'), (e) => console.log('diagnostico: ' + e));
}, 6000);
