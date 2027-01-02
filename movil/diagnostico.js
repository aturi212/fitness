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
  voz: await window.nativoVoz.estado(),
  letra: (await document.fonts.load("16px 'Archivo Voz'")).length > 0,
  ventana: [innerWidth, innerHeight],
  arriba: getComputedStyle(document.documentElement).getPropertyValue('--nav-pb'),
  // 401 vale: ha llegado a Supabase, que rechaza la clave de mentira
  red: await fetch('https://rffzgrpoffosqfkqutqq.supabase.co/auth/v1/health',
    { headers: { apikey: 'prueba' }, signal: AbortSignal.timeout(15000) }).then((r) => r.status, String),
});

// El entreno en la pantalla bloqueada, de verdad: se empieza uno, se pulsan los
// botones de la tarjeta y se mira que la app se entere. Cada `imagen` es un dibujo.
const espera = (ms) => new Promise((r) => setTimeout(r, ms));
async function entreno() {
  const probar = (o) => window.Capacitor.nativePromise('Entreno', 'probar', o);
  const app = () => ({
    pos: document.getElementById('trackerPos').textContent,
    hechas: document.querySelectorAll('#trackerBody .checked').length,
    kg: document.querySelector('#trackerBody tr.completed [data-field="kg"]')?.value,
    descansa: document.getElementById('restTimer').classList.contains('show'),
  });
  localStorage.setItem('fitness_history_v1', JSON.stringify({
    'bench-press-barbell': [{ date: '2026-01-01T10:00:00Z', sets: [{ kg: 80, reps: 8 }, { kg: 80, reps: 7 }] }],
    'barbell-row': [{ date: '2026-01-01T10:00:00Z', sets: [{ kg: 70, reps: 10 }] }] }));
  window.ROUTINES.routines.prueba = { name: 'Torso', exercises: [
    { exerciseId: 'bench-press-barbell', sets: 2, restSec: 120, repsTarget: '6-8' },
    { exerciseId: 'barbell-row', sets: 4, restSec: 90, repsTarget: '8-10' }] };
  const r = {};
  window.__empezar('prueba');
  await espera(6000);
  r.serie = await probar({ imagen: 'v1-serie' });
  await probar({ boton: 'kg' });
  r.descanso = await probar({ boton: 'serie', imagen: 'v2-descanso' });
  await espera(1500);
  r.appTrasSerie = app();
  await probar({ boton: 'seguir' });
  r.ultima = await probar({ boton: 'serie', imagen: 'v3-descanso-ultima' });
  r.completo = await probar({ imagen: 'v4-completo', caducada: true });
  await probar({ boton: 'seguir' });
  await espera(1500);
  r.appTrasSeguir = app();
  window.nativoEntreno(null);
  // iOS la da por quitada a su ritmo: en un simulador atascado tarda más de un segundo
  for (let i = 0; i < 10; i++) {
    await espera(1000);
    r.quitado = await probar({});
    if (!r.quitado.vivas) break;
  }
  r.widgets = await probar({ widgets: JSON.stringify({ ...window.appFotoWidgets(), dias: { [window.appFotoWidgets().fecha]: { estado: 'toca', nombre: 'Torso', corto: 'A las 18:30', largo: 'A las 18:30' } }, comida: [0.62, 0.45, 0.38, 0.5], sueno: 84, pasos: 6420 }) });
  // Otro, que se queda puesto para la captura de la isla
  window.__empezar('prueba');
  await espera(6000);
  await probar({ boton: 'serie' });
  r.otro = await probar({});
  r.ok = !!r.widgets.widgets && r.serie.vivas === 1 && r.quitado.vivas === 0 && r.otro.vivas === 1
    && r.appTrasSerie.hechas === 1 && r.appTrasSerie.kg === '82.5' && r.appTrasSerie.descansa
    && r.appTrasSeguir.hechas === 2 && r.appTrasSeguir.pos === 'EJ 2 DE 2' && !r.appTrasSeguir.descansa
    && [r.serie, r.descanso, r.ultima, r.completo].every((x) => x.alto > 60 && x.alto <= 160);
  return r;
}
setTimeout(async () => {
  const tope = new Promise((r) => setTimeout(() => r({ fallo: 'tarda más de 25 s' }), 25000));
  const datos = await Promise.race([mirar().catch((e) => ({ fallo: String(e) })), tope]);
  datos.entreno = await Promise.race([entreno().catch((e) => ({ fallo: String(e?.message || e) })),
    espera(60000).then(() => ({ fallo: 'tarda más de 60 s' }))]);
  await Filesystem.writeFile({ path: 'diagnostico.json', data: JSON.stringify({ ...datos, errores }),
    directory: Directory.Documents, encoding: Encoding.UTF8 })
    .then(() => console.log('diagnostico: escrito'), (e) => console.log('diagnostico: ' + e));
}, 6000);
