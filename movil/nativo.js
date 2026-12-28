// Lo que la app hace mejor dentro del iPhone que en Safari. Se carga antes que
// el código de la web y se engancha a lo que esta ya usa, así index.html casi
// no sabe si está en una app.
import { Capacitor } from '@capacitor/core';
import { Browser } from '@capacitor/browser';
import { Directory, Encoding, Filesystem } from '@capacitor/filesystem';
import { Haptics, ImpactStyle, NotificationType } from '@capacitor/haptics';
import { LocalNotifications } from '@capacitor/local-notifications';
import { Share } from '@capacitor/share';

if (Capacitor.isNativePlatform()) {
  const callar = () => {};

  // Vibración: Safari no la tiene. Un toque suelto es un golpe seco; un patrón
  // (serie hecha, fin del descanso) es el aviso de «conseguido» del sistema.
  navigator.vibrate = (patron) => {
    const ms = [].concat(patron);
    if (!ms.some(Boolean)) return true;
    (ms.length > 1
      ? Haptics.notification({ type: NotificationType.Success })
      : Haptics.impact({ style: ms[0] > 15 ? ImpactStyle.Medium : ImpactStyle.Light })).catch(callar);
    return true;
  };

  // Fin del descanso con el móvil bloqueado o en otra app. Con la app delante
  // iOS no lo enseña (presentationOptions vacío): ahí ya está el contador.
  const DESCANSO = 1;
  let turno = Promise.resolve(); // en orden: un aviso viejo no pisa al nuevo
  const enOrden = (f) => { turno = turno.then(f).catch(callar); };
  const quitar = () => LocalNotifications.cancel({ notifications: [{ id: DESCANSO }] });
  window.nativoDescanso = (fin) => enOrden(async () => {
    await quitar();
    if (!fin || fin <= Date.now()) return;
    let { display } = await LocalNotifications.checkPermissions();
    if (display.startsWith('prompt')) ({ display } = await LocalNotifications.requestPermissions());
    if (display !== 'granted' || fin <= Date.now()) return;
    await LocalNotifications.schedule({ notifications: [{
      id: DESCANSO, title: 'Descanso terminado', body: 'Vamos a por la siguiente serie.',
      sound: 'default', schedule: { at: new Date(fin) },
    }] });
  });
  // Si iOS cerró la app a mitad de un descanso, el aviso ya no tiene dueño. Al
  // recuperar el entreno se vuelve a poner.
  enOrden(quitar);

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
