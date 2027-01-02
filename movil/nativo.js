// Lo que la app hace mejor dentro del iPhone que en Safari. Se carga antes que
// el código de la web y se engancha a lo que esta ya usa, así index.html casi
// no sabe si está en una app.
import { Capacitor, registerPlugin } from '@capacitor/core';
import { Browser } from '@capacitor/browser';
import { Directory, Encoding, Filesystem } from '@capacitor/filesystem';
import { Haptics, ImpactStyle, NotificationType } from '@capacitor/haptics';
import { LocalNotifications } from '@capacitor/local-notifications';
import { Share } from '@capacitor/share';

if (Capacitor.isNativePlatform()) {
  const callar = () => {};

  // Vibración: Safari no la tiene. Un toque suelto es un golpe seco; un patrón
  // (serie hecha, fin del descanso) es el aviso de «conseguido» del sistema.
  let ultima = 0; // para que un mismo toque no vibre dos veces
  navigator.vibrate = (patron) => {
    const ms = [].concat(patron);
    if (!ms.some(Boolean)) return true;
    ultima = Date.now();
    (ms.length > 1
      ? Haptics.notification({ type: NotificationType.Success })
      : Haptics.impact({ style: ms[0] > 15 ? ImpactStyle.Medium : ImpactStyle.Light })).catch(callar);
    return true;
  };

  // Las demás, por nombre. «letra» y «toque» son el roce de las ruedas de iOS,
  // el más suave que hay; solo suena con selectionStart hecho.
  Haptics.selectionStart().catch(callar);
  const VIBRA = {
    letra: () => Haptics.selectionChanged(),
    toque: () => Haptics.selectionChanged(),
    boton: () => Haptics.impact({ style: ImpactStyle.Light }),
    hecho: () => Haptics.notification({ type: NotificationType.Success }),
    error: () => Haptics.notification({ type: NotificationType.Error }),
  };
  window.nativoVibra = (cual) => { ultima = Date.now(); VIBRA[cual]?.().catch(callar); };

  // Al tocar: pestañas, selectores y ventanas, un roce; botón principal, un golpe
  // ligero. Si lo que se toca ya vibra por su cuenta, manda eso.
  const ROCE = 'nav.bottom button, .seg-btn, [data-coach], .coach-fab, #routinesBtn, #trCalBtn, #planBtn, #metricsToggle, input[type="checkbox"]';
  document.addEventListener('click', (e) => {
    const cual = e.target.closest?.('.btn-primary') ? 'boton' : e.target.closest?.(ROCE) ? 'toque' : null;
    if (cual) setTimeout(() => { if (Date.now() - ultima > 100) window.nativoVibra(cual); }, 0);
  }, true);

  // Fin del descanso con el móvil bloqueado o en otra app: solo vibra, salvo que
  // en Ajustes se pida con cartel (AvisoDescanso, en Entreno.swift). Con la app
  // delante iOS no lo enseña (presentationOptions vacío): ahí ya está el contador.
  const Entreno = registerPlugin('Entreno');
  let turno = Promise.resolve(); // en orden: un aviso viejo no pisa al nuevo
  const enOrden = (f) => { turno = turno.then(f).catch(callar); };
  window.nativoDescanso = (fin, cartel) => enOrden(async () => {
    await Entreno.avisar({});
    if (!fin || fin <= Date.now()) return;
    let { display } = await LocalNotifications.checkPermissions();
    if (display.startsWith('prompt')) ({ display } = await LocalNotifications.requestPermissions());
    if (display === 'granted') await Entreno.avisar({ fin, cartel: !!cartel });
  });
  // Si iOS cerró la app a mitad de un descanso, el aviso ya no tiene dueño. Al
  // recuperar el entreno se vuelve a poner.
  window.nativoDescanso(0);

  // El entreno en la pantalla bloqueada (EntrenoPlugin.swift). Se manda cada
  // cambio; si allí se ha pulsado algo que aquí no consta, lo devuelve y manda.
  let ultimaFoto = '';
  window.nativoEntreno = (foto) => {
    const json = foto ? JSON.stringify(foto) : '';
    if (foto && json === ultimaFoto) return;
    ultimaFoto = json;
    if (!foto) { Entreno.quitar().catch(callar); return; }
    Entreno.poner({ json }).then((r) => {
      if (r.json) { ultimaFoto = ''; window.appTraerEntreno?.(JSON.parse(r.json)); }
    }).catch(() => { ultimaFoto = ''; });
  };
  window.nativoEntrenoLeer = async () => {
    const { json } = await Entreno.leer();
    return json ? JSON.parse(json) : null;
  };
  Entreno.addListener('cambio', ({ json }) => { ultimaFoto = ''; window.appTraerEntreno?.(JSON.parse(json)); });

  // Los widgets de inicio (Inicio.swift): la foto del día, solo si ha cambiado
  let ultimosWidgets = null;
  window.nativoWidgets = (foto) => {
    const json = foto ? JSON.stringify(foto) : '';
    if (json === ultimosWidgets) return;
    ultimosWidgets = json;
    Entreno.widgets({ json }).catch((e) => { ultimosWidgets = null; console.log(`widgets: ${e?.message}`); });
  };
  Entreno.addListener('abrir', ({ que }) => {
    const ir = () => window.appAbrir?.(que);
    if (document.readyState === 'complete') ir(); else window.addEventListener('load', ir, { once: true });
  });

  // Apple Salud (SaludPlugin.swift)
  window.nativoSalud = registerPlugin('Salud');
  // Mandar la carrera de hoy al Apple Watch (RelojPlugin.swift)
  window.nativoReloj = registerPlugin('Reloj');

  // Dictado para el Coach (VozPlugin.swift)
  window.nativoVoz = registerPlugin('Voz');

  // Entrar con Apple o Google (CuentaPlugin.swift)
  window.nativoCuenta = registerPlugin('Cuenta');

  // YouTube no deja incrustar sus vídeos en una app sin dirección web propia
  window.nativoVideo = (url) => { Browser.open({ url }).catch(callar); };

  // Compartir archivos (la copia de mis datos)
  const compartir = navigator.share?.bind(navigator);
  const puede = navigator.canShare?.bind(navigator);
  navigator.canShare = (d) => (d?.files?.length ? true : !!puede?.(d));
  navigator.share = async (d) => {
    if (!d?.files?.length) return compartir(d);
    const files = [];
    for (const f of d.files) {
      const { uri } = await Filesystem.writeFile({
        path: f.name, data: await f.text(), directory: Directory.Cache, encoding: Encoding.UTF8,
      });
      files.push(uri);
    }
    try { await Share.share({ files }); } catch (e) {
      // Cerrar la hoja de compartir no es un error
      if (!/cancel/i.test(e?.message || '')) throw e;
    } finally {
      // La copia lleva datos de salud: no se queda en el móvil
      await Promise.all(d.files.map((f) =>
        Filesystem.deleteFile({ path: f.name, directory: Directory.Cache }).catch(callar)));
    }
  };

  // El enlace de «nueva contraseña» llega por correo y se abre en la web
  window.nativoWeb = 'https://aturi212.github.io/fitness/';
}
